import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { CreatePlatformCompanyInput } from "../../schemas/platform-company.schema";
import { companyLocationZoneDefaultsService } from "./company-location-zone-defaults.service";
import { userInvitationService } from "../identity/user-invitation.service";
import { normalizeEmail } from "../../utils/password";
import {
  createCompanyWithinTransaction,
  type CreatePlatformCompanyOptions,
} from "./platform-company-create.core";

export type { CreatePlatformCompanyOptions };
import { getDuplicateKeyConstraint, isDuplicateKeyError } from "../../utils/sql-server-errors";

function mapCompanyCreateDuplicateError(error: unknown): never {
  const constraint = getDuplicateKeyConstraint(error)?.toLowerCase() ?? "";
  if (constraint.includes("uq_companies_name") || constraint.includes("companies_name")) {
    throw new AppError(
      409,
      "COMPANY_NAME_ALREADY_EXISTS",
      "Ya existe una empresa con ese nombre.",
    );
  }
  if (constraint.includes("token_hash")) {
    throw new AppError(
      409,
      "INVITATION_TOKEN_CONFLICT",
      "No se pudo emitir la invitación del dueño. Reintentá la creación.",
    );
  }
  if (constraint.includes("company_email") || constraint.includes("pending")) {
    throw new AppError(
      409,
      "INVITATION_ALREADY_PENDING",
      "Ya existe una invitación pendiente para ese email en la empresa.",
    );
  }
  throw new AppError(
    500,
    "COMPANY_CREATE_CONFLICT",
    "No se pudo crear la empresa por un conflicto de datos. Reintentá.",
  );
}

export const platformCompanyService = {
  async listCompanies() {
    return companyRepository.listForPlatformAdmin();
  },

  async listCompanyLookups(query: { search?: string; limit?: number; id?: string }) {
    return companyRepository.listPlatformAdminLookups(query);
  },

  async createCompany(
    input: CreatePlatformCompanyInput,
    actorUserId: string,
    options?: CreatePlatformCompanyOptions,
  ) {
    const existingCompany = await companyRepository.findByName(input.name.trim());
    if (existingCompany) {
      throw new AppError(
        409,
        "COMPANY_NAME_ALREADY_EXISTS",
        "Ya existe una empresa con ese nombre.",
      );
    }

    const email = normalizeEmail(input.owner.email);
    const existingOwner = await userRepository.findByEmail(email);
    if (options?.provisionedOwner) {
      if (existingOwner) {
        throw new AppError(
          409,
          "PUBLIC_REGISTRATION_EMAIL_IN_USE",
          "Ya existe una cuenta con este correo. Iniciá sesión o usá otro email.",
        );
      }
    }

    const pool = getPool();
    const transaction = new sql.Transaction(pool);

    let company: Awaited<ReturnType<typeof companyRepository.create>>;
    let invitation: Awaited<ReturnType<typeof createCompanyWithinTransaction>>["invitation"];
    let rawToken = "";

    try {
      await transaction.begin();

      const createOptions: CreatePlatformCompanyOptions = {
        invitationOrigin: options?.invitationOrigin,
        provisionedOwner: options?.provisionedOwner,
        targetUserId: options?.provisionedOwner ? undefined : (existingOwner?.id ?? null),
      };
      const created = await createCompanyWithinTransaction(
        transaction,
        input,
        actorUserId,
        createOptions,
      );
      company = created.company;
      invitation = created.invitation;
      rawToken = created.rawToken;

      await transaction.commit();
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // Avoid masking the original error if rollback fails after abort.
      }
      if (isDuplicateKeyError(error)) {
        mapCompanyCreateDuplicateError(error);
      }
      throw error;
    }

    // Post-commit: best-effort geocoding for default zones (shared global catalog).
    companyLocationZoneDefaultsService.scheduleGeocodingBackfillForCompany(company.id);

    // Post-commit delivery: never roll back company creation on email/lookup failures.
    const emailResult = await userInvitationService.deliverEmail(invitation.id, rawToken);

    return {
      data: {
        company: {
          id: company.id,
          name: company.name,
          status: company.status,
          defaultTimezone: company.defaultTimezone,
        },
        ownerInvitation: {
          id: invitation.id,
          email: invitation.emailNormalized,
          status: invitation.status,
          expiresAt: invitation.expiresAt,
          emailSent: emailResult.sent,
          publicErrorCode: emailResult.publicErrorCode,
          deliveryStatus: emailResult.sent
            ? "SENT"
            : emailResult.publicErrorCode
              ? "FAILED"
              : "PENDING",
        },
        message: emailResult.sent
          ? "Empresa creada. Se envió una invitación al dueño para activar su acceso."
          : "Empresa creada e invitación pendiente. El correo no se pudo enviar; reenviá desde la empresa.",
      },
    };
  },
};
