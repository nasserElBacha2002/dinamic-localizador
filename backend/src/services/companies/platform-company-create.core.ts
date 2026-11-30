import sql from "mssql";
import { DEFAULT_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import {
  DEFAULT_COMPANY_OPERATIONAL_SETTINGS,
  toCompanySettingsInput,
} from "../../constants/company-settings";
import type { CreatePlatformCompanyInput } from "../../schemas/platform-company.schema";
import { companyModuleRepository } from "../../repositories/companies/company-module.repository";
import { companyRepository } from "../../repositories/companies/company.repository";
import { companySettingsRepository } from "../../repositories/companies/company-settings.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { UserInvitationOrigin } from "../../types/user-invitation";
import { normalizeEmail } from "../../utils/password";
import { generateInvitationToken, hashInvitationToken } from "../../utils/identity/invitation-token";
import { companyAbsenceSettingsService } from "./company-absence-settings.service";
import { companyLocationZoneDefaultsService } from "./company-location-zone-defaults.service";
import { companyWorkScheduleService } from "./company-work-schedule.service";
import { invitationExpiresAt, persistPendingInvitation } from "../identity/user-invitation.service";

export type CreatePlatformCompanyOptions = {
  invitationOrigin?: UserInvitationOrigin;
  provisionedOwner?: {
    passwordHash: string;
  };
  targetUserId?: string | null;
};

export type CompanyCreateWithinTransactionResult = {
  company: Awaited<ReturnType<typeof companyRepository.create>>;
  invitation: Awaited<ReturnType<typeof persistPendingInvitation>>;
  rawToken: string;
};

/** Persists company, settings, modules, optional owner user and pending invitation inside an open transaction. */
export async function createCompanyWithinTransaction(
  transaction: sql.Transaction,
  input: CreatePlatformCompanyInput,
  actorUserId: string,
  options?: CreatePlatformCompanyOptions,
): Promise<CompanyCreateWithinTransactionResult> {
  const email = normalizeEmail(input.owner.email);
  const invitationOrigin: UserInvitationOrigin =
    options?.invitationOrigin ?? "COMPANY_CREATE";
  const rawToken = generateInvitationToken();
  const tokenHash = hashInvitationToken(rawToken);
  const expiresAt = invitationExpiresAt();

  const company = await companyRepository.create(
    {
      name: input.name.trim(),
      defaultTimezone: input.defaultTimezone,
      status: input.status,
    },
    transaction,
  );

  const defaultSettings = toCompanySettingsInput();
  const settingsInput = {
    ...defaultSettings,
    ...input.settings,
    operationTimezone:
      input.settings?.operationTimezone ?? input.defaultTimezone ?? defaultSettings.operationTimezone,
  };

  await companySettingsRepository.create(company.id, settingsInput, transaction);
  await companyAbsenceSettingsService.ensureAbsenceCatalogForCompany(company.id, transaction);
  await companyWorkScheduleService.ensureDefaultForCompany(
    company.id,
    settingsInput.operationTimezone,
    transaction,
    {
      startTime:
        settingsInput.defaultOperationStartTime ??
        DEFAULT_COMPANY_OPERATIONAL_SETTINGS.defaultOperationStartTime,
      endTime:
        settingsInput.defaultOperationEndTime ??
        DEFAULT_COMPANY_OPERATIONAL_SETTINGS.defaultOperationEndTime,
    },
  );
  await companyLocationZoneDefaultsService.ensureDefaultGenericZonesForCompany(company.id, transaction);
  const { absenceCalendarService } = await import("../absence/absence-calendar.service");
  await absenceCalendarService.bootstrapDefaultCalendar(company.id, {
    timezone: settingsInput.operationTimezone,
    userId: actorUserId,
    transaction,
  });

  const moduleKeys = [...new Set(input.modules?.length ? input.modules : DEFAULT_COMPANY_MODULE_KEYS)];
  await companyModuleRepository.bulkEnable(company.id, moduleKeys, transaction);

  let ownerUserId: string | null = options?.targetUserId ?? null;
  if (options?.provisionedOwner) {
    const ownerUser = await userRepository.create(
      {
        name: input.owner.name.trim(),
        email,
        passwordHash: options.provisionedOwner.passwordHash,
        role: "ADMIN",
        active: false,
      },
      transaction,
    );
    ownerUserId = ownerUser.id;
  }

  const invitation = await persistPendingInvitation(
    {
      companyId: company.id,
      emailNormalized: email,
      inviteeName: input.owner.name.trim(),
      role: "OWNER",
      invitedByUserId: actorUserId,
      targetUserId: ownerUserId,
      tokenHash,
      origin: invitationOrigin,
      expiresAt,
    },
    transaction,
  );

  return { company, invitation, rawToken };
}