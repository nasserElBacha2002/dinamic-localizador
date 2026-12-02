import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import sql from "mssql";
import { ALL_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import { env } from "../../config/env";
import { publicTrialRegistrationConfig } from "../../config/public-trial-registration";
import { publicTrialRegistrationReadiness } from "../../config/public-trial-registration-readiness";
import {
  BILLING_TRIAL_REFERENCE_MARKER,
  defaultTrialDurationDays,
  defaultTrialSeatMax,
} from "../../constants/billing-trial";
import { buildPublicTrialVerificationUrl } from "../../constants/public-trial-registration-routes";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { SubmitPublicTrialRegistrationInput } from "../../schemas/public-company-registration-trial.schema";
import { billingSubscriptionService } from "../billing/billing-subscription.service";
import { resolveConfiguredPublicTrialOffer } from "../../utils/billing/public-trial-offer";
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
  publicTrialRegistrationTaxLockResource,
} from "../../utils/sql-app-lock";
import { createCompanyWithinTransaction } from "./platform-company-create.core";
import { companyLocationZoneDefaultsService } from "./company-location-zone-defaults.service";
import { userInvitationService } from "../identity/user-invitation.service";
import { finalizePublicTrialOwnerAccessInTransaction } from "./public-trial-owner-access.finalize";

const GENERIC_ACK_MESSAGE =
  "Si el correo es válido, te enviamos instrucciones para verificar tu cuenta.";

const maskEmail = (email: string): string => {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
};

const genericPendingResponse = (ownerEmail: string) => ({
  requestId: randomUUID(),
  status: "PENDING_EMAIL_VERIFICATION" as const,
  message: GENERIC_ACK_MESSAGE,
  ownerEmailMasked: maskEmail(ownerEmail),
});

const hashesEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
};

const assertOperationalTrialRegistration = async (): Promise<void> => {
  const { ready } = await publicTrialRegistrationReadiness.assess();
  if (!ready) {
    throw new AppError(
      503,
      "PUBLIC_TRIAL_REGISTRATION_UNAVAILABLE",
      "El registro de prueba gratuita no está disponible en este entorno.",
    );
  }
};

const deliverTrialVerificationEmail = async (input: {
  ownerEmail: string;
  verificationToken: string;
  requestId: string;
}): Promise<void> => {
  const baseUrl = publicTrialRegistrationConfig.verificationBaseUrl();
  if (!baseUrl) {
    throw new AppError(
      503,
      "PUBLIC_TRIAL_EMAIL_NOT_CONFIGURED",
      "El registro de prueba gratuita no está disponible en este entorno.",
    );
  }
  const verifyUrl = buildPublicTrialVerificationUrl(baseUrl, input.verificationToken, input.requestId);
  const result = await sendEmail({
    to: input.ownerEmail,
    subject: "Confirmá tu correo — prueba gratuita Dinamic Operations",
    text: `Recibimos tu solicitud. Abrí este enlace para activar tu prueba gratuita:\n${verifyUrl}`,
    html: `<p>Recibimos tu solicitud.</p><p><a href="${verifyUrl.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">Verificar correo</a></p>`,
  });
  if (!result.sent && env.NODE_ENV === "production") {
    throw new AppError(
      503,
      "PUBLIC_TRIAL_EMAIL_DELIVERY_FAILED",
      "No pudimos enviar el correo de verificación. Intentá más tarde.",
    );
  }
};

const generateVerificationToken = (): string => randomBytes(32).toString("base64url");

export const publicCompanyRegistrationTrialService = {
  isEnabled(): boolean {
    return publicTrialRegistrationConfig.isEnabled();
  },

  async getStatus() {
    return publicTrialRegistrationReadiness.getPublicStatus();
  },

  async getPublicOffer() {
    await assertOperationalTrialRegistration();
    const offer = await resolveConfiguredPublicTrialOffer();
    return {
      planDisplayName: offer.planDisplayName,
      tierDisplayName: offer.tierDisplayName,
      amount: offer.agreedAmount,
      currency: offer.currency,
      billingPeriod: offer.billingPeriod,
      priceKind: offer.priceKind,
      seatMin: offer.seatMin,
      seatMax: offer.seatMax,
      durationDays: defaultTrialDurationDays(),
      validatedAt: offer.validatedAt.toISOString(),
    };
  },

  async submitRegistration(input: SubmitPublicTrialRegistrationInput) {
    await assertOperationalTrialRegistration();

    const ownerEmail = normalizeEmail(input.owner.email);

    if (input.companyWebsite.trim().length > 0) {
      return genericPendingResponse(ownerEmail);
    }

    const rawTaxId = input.company.taxId?.trim() ?? "";
    let taxIdNormalized: string | null = null;
    if (rawTaxId.length > 0) {
      if (!isValidArgentinaCuit(rawTaxId)) {
        throw new AppError(400, "PUBLIC_TRIAL_REQUEST_INVALID", GENERIC_ACK_MESSAGE);
      }
      taxIdNormalized = normalizeArgentinaTaxId(rawTaxId);
    }
    const companyName = input.company.name.trim();
    const idempotencyKey = input.registrationRequestKey.trim();

    const validatedOffer = await resolveConfiguredPublicTrialOffer();

    const requestDigest = computePublicTrialRegistrationDigest({
      companyName,
      defaultTimezone: input.company.defaultTimezone,
      taxIdNormalized: taxIdNormalized ?? "",
      ownerName: input.owner.name.trim(),
      ownerEmail,
      billingPlanId: validatedOffer.billingPlanId,
      billingPlanTierId: validatedOffer.billingPlanTierId,
      billingPlanPriceId: validatedOffer.billingPlanPriceId,
      amount: validatedOffer.agreedAmount,
      currency: validatedOffer.currency,
      billingPeriod: validatedOffer.billingPeriod,
      priceKind: validatedOffer.priceKind,
      seatMin: validatedOffer.seatMin,
      seatMax: validatedOffer.seatMax,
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
          message: GENERIC_ACK_MESSAGE,
        };
      }
      try {
        const verificationToken = generateVerificationToken();
        const tokenHash = hashTrialVerificationToken(verificationToken);
        const tokenExpiresAt = new Date(Date.now() + publicTrialRegistrationConfig.verificationTtlMs());
        await companyRegistrationRequestRepository.rotateTrialVerificationToken(existing.id, {
          emailVerificationTokenHash: tokenHash,
          verificationTokenExpiresAt: tokenExpiresAt,
        });
        await deliverTrialVerificationEmail({
          ownerEmail,
          verificationToken,
          requestId: existing.id,
        });
      } catch {
        // Idempotent submit: request exists; do not reveal delivery failures.
      }
      return {
        requestId: existing.id,
        status: "PENDING_EMAIL_VERIFICATION" as const,
        message: GENERIC_ACK_MESSAGE,
        ownerEmailMasked: maskEmail(ownerEmail),
      };
    }

    const user = await userRepository.findByEmail(ownerEmail);
    if (user) {
      return genericPendingResponse(ownerEmail);
    }

    if (taxIdNormalized) {
      const provisionedConflict =
        await companyRegistrationRequestRepository.findProvisionedTrialByTaxId(taxIdNormalized);
      if (provisionedConflict) {
        return genericPendingResponse(ownerEmail);
      }
    }

    const verificationToken = generateVerificationToken();
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const tokenExpiresAt = new Date(Date.now() + publicTrialRegistrationConfig.verificationTtlMs());
    const snapshot = JSON.stringify({
      offer: validatedOffer,
      taxIdNormalized,
      submittedAt: new Date().toISOString(),
    });

    let created;
    try {
      created = await companyRegistrationRequestRepository.createTrialPending({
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
        ownerPasswordHash: null,
        emailVerificationTokenHash: tokenHash,
        verificationTokenExpiresAt: tokenExpiresAt,
        offerValidatedAt: validatedOffer.validatedAt,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return genericPendingResponse(ownerEmail);
      }
      throw error;
    }

    try {
      await deliverTrialVerificationEmail({
        ownerEmail,
        verificationToken,
        requestId: created.id,
      });
    } catch {
      // Request persisted; user may resend verification.
    }

    return {
      requestId: created.id,
      status: "PENDING_EMAIL_VERIFICATION" as const,
      message: GENERIC_ACK_MESSAGE,
      ownerEmailMasked: maskEmail(ownerEmail),
    };
  },

  async resendVerification(input: { email: string; registrationRequestId?: string }) {
    await assertOperationalTrialRegistration();
    const ownerEmail = normalizeEmail(input.email);
    const pending = await companyRegistrationRequestRepository.findPendingTrialByOwnerEmail(
      ownerEmail,
      input.registrationRequestId,
    );
    if (!pending) {
      return { message: GENERIC_ACK_MESSAGE };
    }

    const verificationToken = generateVerificationToken();
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const tokenExpiresAt = new Date(Date.now() + publicTrialRegistrationConfig.verificationTtlMs());
    await companyRegistrationRequestRepository.rotateTrialVerificationToken(pending.id, {
      emailVerificationTokenHash: tokenHash,
      verificationTokenExpiresAt: tokenExpiresAt,
    });
    try {
      await deliverTrialVerificationEmail({
        ownerEmail,
        verificationToken,
        requestId: pending.id,
      });
    } catch {
      // Do not reveal delivery state.
    }
    return { message: GENERIC_ACK_MESSAGE };
  },

  async verifyAndProvision(input: {
    verificationToken: string;
    registrationRequestId?: string;
    owner: { password: string; passwordConfirmation: string };
  }) {
    await assertOperationalTrialRegistration();

    if (input.owner.password !== input.owner.passwordConfirmation) {
      throw new AppError(400, "PASSWORD_MISMATCH", "La confirmación de contraseña no coincide.");
    }
    assertPasswordPolicy(input.owner.password);
    const passwordHash = await hashPassword(input.owner.password);

    const tokenHash = hashTrialVerificationToken(input.verificationToken);
    let request = await companyRegistrationRequestRepository.findPendingByVerificationTokenHash(
      tokenHash,
      input.registrationRequestId,
    );

    if (!request && input.registrationRequestId) {
      const replayMinutes = env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES ?? 0;
      if (replayMinutes > 0) {
        const provisioned =
          await companyRegistrationRequestRepository.findProvisionedTrialByIdAndTokenHash(
            input.registrationRequestId,
            tokenHash,
          );
        if (
          provisioned?.trialProvisionedAt &&
          provisioned.companyId &&
          Date.now() - new Date(provisioned.trialProvisionedAt).getTime() <=
            replayMinutes * 60 * 1000
        ) {
          return {
            requestId: provisioned.id,
            status: "ACTIVATED" as const,
            companyId: provisioned.companyId,
            message: "Tu empresa ya está activa.",
          };
        }
      }
    }

    if (!request) {
      throw new AppError(404, "PUBLIC_TRIAL_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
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
        throw new AppError(404, "PUBLIC_TRIAL_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
      }
      if (
        !locked.emailVerificationTokenHash ||
        !hashesEqual(locked.emailVerificationTokenHash, tokenHash)
      ) {
        throw new AppError(404, "PUBLIC_TRIAL_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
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
        throw new AppError(409, "PUBLIC_TRIAL_NOT_PENDING", GENERIC_ACK_MESSAGE);
      }
      if (
        locked.emailVerificationTokenExpiresAt &&
        new Date(locked.emailVerificationTokenExpiresAt).getTime() < Date.now()
      ) {
        throw new AppError(410, "PUBLIC_TRIAL_VERIFICATION_EXPIRED", GENERIC_ACK_MESSAGE);
      }

      if (locked.taxIdNormalized) {
        await acquireTransactionAppLock(transaction, {
          resource: publicTrialRegistrationTaxLockResource(locked.taxIdNormalized),
        });

        const taxConflict =
          await companyRegistrationRequestRepository.findProvisionedTrialByTaxIdInTransaction(
            transaction,
            locked.taxIdNormalized,
            locked.id,
          );
        if (taxConflict) {
          throw new AppError(409, "PUBLIC_TRIAL_CUIT_ALREADY_USED", GENERIC_ACK_MESSAGE);
        }
      }

      const existingCompany = await companyRepository.findByName(locked.companyName);
      if (existingCompany) {
        throw new AppError(409, "PUBLIC_REGISTRATION_COMPANY_EXISTS", GENERIC_ACK_MESSAGE);
      }

      const actorUserId =
        env.PUBLIC_REGISTRATION_ACTOR_USER_ID ??
        (await userRepository.findFirstActivePlatformAdmin())?.id;
      if (!actorUserId) {
        throw new AppError(503, "PUBLIC_REGISTRATION_ACTOR_UNAVAILABLE", GENERIC_ACK_MESSAGE);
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
          provisionedOwner: { passwordHash },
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

      await finalizePublicTrialOwnerAccessInTransaction(transaction, {
        companyId: provisioned.company.id,
        ownerEmailNormalized: locked.ownerEmailNormalized,
        invitationId: provisioned.invitation.id,
      });

      await companyRegistrationRequestRepository.markTrialProvisioned(transaction, {
        requestId: locked.id,
        companyId: provisioned.company.id,
        billingSubscriptionId: subscription.id,
        emailVerifiedAt: trialStartedAt,
        trialProvisionedAt: trialStartedAt,
      });

      await transaction.commit();

      try {
        companyLocationZoneDefaultsService.scheduleGeocodingBackfillForCompany(provisioned.company.id);
      } catch {
        // Post-commit side effect; provisioning already succeeded.
      }
      try {
        if (provisioned.invitation && provisioned.rawToken) {
          await userInvitationService.deliverEmail(provisioned.invitation.id, provisioned.rawToken);
        }
      } catch {
        // Post-commit invitation email; owner may use credentials from registration.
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