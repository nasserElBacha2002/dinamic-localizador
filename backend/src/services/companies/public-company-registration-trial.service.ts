import { randomBytes, randomUUID } from "node:crypto";
import sql from "mssql";
import { ALL_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import { env } from "../../config/env";
import { publicTrialRegistrationConfig } from "../../config/public-trial-registration";
import {
  BILLING_TRIAL_REFERENCE_MARKER,
  defaultTrialDurationDays,
  defaultTrialSeatMax,
} from "../../constants/billing-trial";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { SubmitPublicTrialRegistrationInput } from "../../schemas/public-company-registration-trial.schema";
import { billingSubscriptionService } from "../billing/billing-subscription.service";
import { publicTrialOfferValidator } from "../../utils/billing/public-trial-offer";
import { sendEmail } from "../email.service";
import { isValidArgentinaCuit, normalizeArgentinaTaxId } from "../../utils/companies/argentina-cuit";
import {
  computePublicTrialRegistrationDigest,
  hashTrialVerificationToken,
} from "../../utils/companies/public-trial-registration-idempotency";
import { hashPassword, normalizeEmail } from "../../utils/password";
import { assertPasswordPolicy } from "../../utils/password-policy";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";
import {
  acquireTransactionAppLock,
  publicCompanyRegistrationLockResource,
} from "../../utils/sql-app-lock";
import { createCompanyWithinTransaction } from "./platform-company-create.core";
import { companyLocationZoneDefaultsService } from "./company-location-zone-defaults.service";
import { userInvitationService } from "../identity/user-invitation.service";

const GENERIC_CONFLICT_MESSAGE =
  "Si el correo es válido, te enviamos instrucciones para verificar tu cuenta.";

const maskEmail = (email: string): string => {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
};

const assertTrialRegistrationEnabled = (): void => {
  if (!publicTrialRegistrationConfig.isEnabled()) {
    throw new AppError(
      503,
      "PUBLIC_TRIAL_REGISTRATION_DISABLED",
      "El registro de prueba gratuita no está disponible en este entorno.",
    );
  }
};

const generateVerificationToken = (): string => randomBytes(32).toString("base64url");

export const publicCompanyRegistrationTrialService = {
  isEnabled(): boolean {
    return publicTrialRegistrationConfig.isEnabled();
  },

  async submitRegistration(input: SubmitPublicTrialRegistrationInput) {
    assertTrialRegistrationEnabled();

    if (input.companyWebsite.trim().length > 0) {
      return {
        requestId: randomUUID(),
        status: "CANCELLED" as const,
        message: GENERIC_CONFLICT_MESSAGE,
      };
    }

    if (!isValidArgentinaCuit(input.company.taxId)) {
      throw new AppError(400, "PUBLIC_TRIAL_CUIT_INVALID", "El CUIT ingresado no es válido.");
    }

    const taxIdNormalized = normalizeArgentinaTaxId(input.company.taxId);
    const ownerEmail = normalizeEmail(input.owner.email);
    const companyName = input.company.name.trim();
    const idempotencyKey = input.registrationRequestKey.trim();

    if (input.owner.password !== input.owner.passwordConfirmation) {
      throw new AppError(400, "PASSWORD_MISMATCH", "La confirmación de contraseña no coincide.");
    }
    assertPasswordPolicy(input.owner.password);

    const validatedOffer = await publicTrialOfferValidator.validatePublicTrialOfferSelection(
      input.commercialSelection,
    );

    const requestDigest = computePublicTrialRegistrationDigest({
      companyName,
      defaultTimezone: input.company.defaultTimezone,
      taxIdNormalized,
      ownerName: input.owner.name.trim(),
      ownerEmail,
      billingPlanId: validatedOffer.billingPlanId,
      billingPlanTierId: validatedOffer.billingPlanTierId,
      billingPlanPriceId: validatedOffer.billingPlanPriceId,
      amount: input.confirmedCommercialReview.amount,
      currency: input.confirmedCommercialReview.currency,
      billingPeriod: input.confirmedCommercialReview.billingPeriod,
      priceKind: input.confirmedCommercialReview.priceKind,
      seatMin: input.confirmedCommercialReview.seatMin,
      seatMax: input.confirmedCommercialReview.seatMax,
    });

    const existing = await companyRegistrationRequestRepository.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      if (existing.requestDigest !== requestDigest) {
        throw new AppError(409, "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT", "Clave de registro ya utilizada.");
      }
      if (existing.trialProvisionedAt) {
        return {
          requestId: existing.id,
          status: "ACTIVATED" as const,
          message: GENERIC_CONFLICT_MESSAGE,
          companyId: existing.companyId ?? undefined,
        };
      }
      return {
        requestId: existing.id,
        status: "PENDING_EMAIL_VERIFICATION" as const,
        message: GENERIC_CONFLICT_MESSAGE,
        ownerEmailMasked: maskEmail(ownerEmail),
      };
    }

    const user = await userRepository.findByEmail(ownerEmail);
    if (user?.isPlatformAdmin) {
      throw new AppError(403, "PUBLIC_REGISTRATION_FORBIDDEN", "No podés solicitar un alta pública con este correo.");
    }
    if (user) {
      throw new AppError(409, "PUBLIC_REGISTRATION_EMAIL_IN_USE", "Ya existe una cuenta con este correo.");
    }

    const provisionedConflict =
      await companyRegistrationRequestRepository.findProvisionedTrialByTaxId(taxIdNormalized);
    if (provisionedConflict) {
      return {
        requestId: provisionedConflict.id,
        status: "REJECTED" as const,
        message: GENERIC_CONFLICT_MESSAGE,
      };
    }

    const verificationToken = generateVerificationToken();
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const tokenExpiresAt = new Date(Date.now() + publicTrialRegistrationConfig.verificationTtlMs());
    const passwordHash = await hashPassword(input.owner.password);

    const snapshot = JSON.stringify({
      offer: validatedOffer,
      taxIdNormalized,
      submittedAt: new Date().toISOString(),
    });

    const created = await companyRegistrationRequestRepository.createTrialPending({
      companyName,
      defaultTimezone: input.company.defaultTimezone,
      ownerName: input.owner.name.trim(),
      ownerEmailNormalized: ownerEmail,
      billingPlanId: validatedOffer.billingPlanId,
      billingPlanTierId: validatedOffer.billingPlanTierId,
      billingPlanPriceId: validatedOffer.billingPlanPriceId,
      agreedAmount: validatedOffer.agreedAmount,
      currency: validatedOffer.currency,
      billingPeriod: validatedOffer.billingPeriod,
      priceKind: validatedOffer.priceKind,
      seatMin: validatedOffer.seatMin,
      seatMax: validatedOffer.seatMax,
      commercialSnapshot: snapshot,
      idempotencyKey,
      requestDigest,
      taxIdNormalized,
      ownerPasswordHash: passwordHash,
      emailVerificationTokenHash: tokenHash,
      verificationTokenExpiresAt: tokenExpiresAt,
      offerValidatedAt: validatedOffer.validatedAt,
    });

    const baseUrl = publicTrialRegistrationConfig.verificationBaseUrl();
    if (baseUrl) {
      const verifyUrl = `${baseUrl.replace(/\/$/, "")}/registro/verificar-prueba?token=${encodeURIComponent(verificationToken)}&requestId=${created.id}`;
      await sendEmail({
        to: ownerEmail,
        subject: "Confirmá tu correo — prueba gratuita Dinamic Operations",
        text: `Abrí este enlace para activar tu prueba gratuita: ${verifyUrl}`,
        html: `<p>Abrí este enlace para activar tu prueba gratuita:</p><p><a href="${verifyUrl}">Verificar correo</a></p>`,
      });
    }

    return {
      requestId: created.id,
      status: "PENDING_EMAIL_VERIFICATION" as const,
      message: GENERIC_CONFLICT_MESSAGE,
      ownerEmailMasked: maskEmail(ownerEmail),
    };
  },

  async verifyAndProvision(input: { verificationToken: string; registrationRequestId?: string }) {
    assertTrialRegistrationEnabled();

    const tokenHash = hashTrialVerificationToken(input.verificationToken);
    const request = await companyRegistrationRequestRepository.findPendingByVerificationTokenHash(
      tokenHash,
      input.registrationRequestId,
    );

    if (!request) {
      throw new AppError(404, "PUBLIC_TRIAL_VERIFICATION_INVALID", GENERIC_CONFLICT_MESSAGE);
    }

    if (request.trialProvisionedAt && request.companyId) {
      return {
        requestId: request.id,
        status: "ACTIVATED" as const,
        companyId: request.companyId,
        message: "Tu empresa ya está activa.",
      };
    }

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      await acquireTransactionAppLock(transaction, {
        resource: publicCompanyRegistrationLockResource(request.idempotencyKey),
      });

      const locked = await companyRegistrationRequestRepository.findByIdForUpdate(
        request.id,
        transaction,
      );
      if (!locked || locked.registrationFlow !== "FREE_TRIAL") {
        throw new AppError(404, "PUBLIC_TRIAL_VERIFICATION_INVALID", GENERIC_CONFLICT_MESSAGE);
      }
      if (locked.trialProvisionedAt && locked.companyId) {
        await transaction.commit();
        return {
          requestId: locked.id,
          status: "ACTIVATED" as const,
          companyId: locked.companyId,
          message: "Tu empresa ya está activa.",
        };
      }
      if (locked.status !== "PENDING_EMAIL_VERIFICATION") {
        throw new AppError(409, "PUBLIC_TRIAL_NOT_PENDING", GENERIC_CONFLICT_MESSAGE);
      }
      if (
        locked.emailVerificationTokenExpiresAt &&
        new Date(locked.emailVerificationTokenExpiresAt).getTime() < Date.now()
      ) {
        throw new AppError(410, "PUBLIC_TRIAL_VERIFICATION_EXPIRED", GENERIC_CONFLICT_MESSAGE);
      }

      const taxConflict =
        await companyRegistrationRequestRepository.findProvisionedTrialByTaxIdInTransaction(
          transaction,
          locked.taxIdNormalized!,
          locked.id,
        );
      if (taxConflict) {
        throw new AppError(409, "PUBLIC_TRIAL_CUIT_ALREADY_USED", GENERIC_CONFLICT_MESSAGE);
      }

      const existingCompany = await companyRepository.findByName(locked.companyName);
      if (existingCompany) {
        throw new AppError(409, "PUBLIC_REGISTRATION_COMPANY_EXISTS", "Ya existe una empresa con ese nombre.");
      }

      const actorUserId =
        env.PUBLIC_REGISTRATION_ACTOR_USER_ID ??
        (await userRepository.findFirstActivePlatformAdmin())?.id;
      if (!actorUserId) {
        throw new AppError(503, "PUBLIC_REGISTRATION_ACTOR_UNAVAILABLE", "No hay actor de plataforma.");
      }

      const trialStartedAt = new Date();
      const trialEndsAt = new Date(
        trialStartedAt.getTime() + defaultTrialDurationDays() * 24 * 60 * 60 * 1000,
      );

      const provisioned = await createCompanyWithinTransaction(
        transaction,
        {
          name: locked.companyName,
          defaultTimezone: locked.defaultTimezone,
          status: "ACTIVE",
          modules: [...ALL_COMPANY_MODULE_KEYS],
          owner: {
            name: locked.ownerName,
            email: locked.ownerEmailNormalized,
          },
        },
        actorUserId,
        {
          invitationOrigin: "PUBLIC_COMPANY_REGISTRATION",
          provisionedOwner: { passwordHash: locked.ownerPasswordHash! },
        },
      );

      const subscription = await billingSubscriptionService.createAdminSubscription({
        companyId: provisioned.company.id,
        billingPlanId: locked.billingPlanId,
        billingPlanTierId: locked.billingPlanTierId,
        effectiveFrom: trialStartedAt,
        effectiveTo: trialEndsAt,
        enlistedTransaction: transaction,
        initialTerms: {
          agreedAmount: locked.agreedAmount,
          currency: locked.currency,
          billingPeriod: locked.billingPeriod,
          priceKind: locked.priceKind,
          billingPlanPriceId: locked.billingPlanPriceId,
          seatMin: locked.seatMin,
          seatMax: defaultTrialSeatMax(),
          effectiveFrom: trialStartedAt,
          effectiveTo: trialEndsAt,
          contractKind: "STANDARD_TRIAL",
          commercialReference: BILLING_TRIAL_REFERENCE_MARKER,
        },
      });

      await companyRegistrationRequestRepository.markTrialProvisioned(transaction, {
        requestId: locked.id,
        companyId: provisioned.company.id,
        billingSubscriptionId: subscription.id,
        emailVerifiedAt: trialStartedAt,
        trialProvisionedAt: trialStartedAt,
      });

      await transaction.commit();

      companyLocationZoneDefaultsService.scheduleGeocodingBackfillForCompany(provisioned.company.id);
      if (provisioned.invitation && provisioned.rawToken) {
        await userInvitationService.deliverEmail(provisioned.invitation.id, provisioned.rawToken);
      }

      return {
        requestId: locked.id,
        status: "ACTIVATED" as const,
        companyId: provisioned.company.id,
        message: "¡Listo! Tu prueba gratuita está activa.",
        trialEndsAt: trialEndsAt.toISOString(),
      };
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // preserve root
      }
      if (isDuplicateKeyError(error)) {
        const replay = await companyRegistrationRequestRepository.findByIdempotencyKey(
          request.idempotencyKey,
        );
        if (replay?.companyId) {
          return {
            requestId: replay.id,
            status: "ACTIVATED" as const,
            companyId: replay.companyId,
            message: "Tu empresa ya está activa.",
          };
        }
      }
      throw error;
    }
  },
};