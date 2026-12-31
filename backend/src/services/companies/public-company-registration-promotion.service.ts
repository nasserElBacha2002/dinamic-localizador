import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import sql from "mssql";
import { ALL_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import { env } from "../../config/env";
import { publicTrialRegistrationConfig } from "../../config/public-trial-registration";
import { publicPromotionRegistrationReadiness } from "../../config/public-trial-registration-readiness";
import { buildPublicPromotionVerificationUrl } from "../../constants/public-promotion-registration-routes";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { SubmitPublicPromotionRegistrationInput } from "../../schemas/public-company-registration-promotion.schema";
import type { CompanyRegistrationRequest } from "../../types/company-registration-request";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { billingCommercialPromotionService } from "../billing/billing-commercial-promotion.service";
import { assertPromotionRegistrationOfferMatchesActive } from "../../utils/companies/public-promotion-registration-offer-match";
import { derivePromotionAdhesionIdempotencyKey } from "../../utils/billing/billing-commercial-promotion-idempotency";
import { billingSubscriptionService } from "../billing/billing-subscription.service";
import { publicCommercialPromotionService } from "../billing/public-commercial-promotion.service";
import {
  promotionCalendarStartInstant,
  promotionEffectiveStartOnFromInstant,
} from "../../utils/companies/public-promotion-registration-calendar";
import { computePublicPromotionRegistrationDigest } from "../../utils/companies/public-promotion-registration-idempotency";
import { hashTrialVerificationToken } from "../../utils/companies/public-trial-registration-idempotency";
import { isValidArgentinaCuit, normalizeArgentinaTaxId } from "../../utils/companies/argentina-cuit";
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
import { sendEmail } from "../email.service";
import {
  sanitizePublicPromotionRegistrationAttribution,
  serializePromotionAttribution,
} from "../../utils/companies/public-promotion-registration-attribution";
import { systemLogger } from "../../utils/system-logs/logger";

const GENERIC_ACK_MESSAGE =
  "Si el correo es válido, te enviamos instrucciones para verificar tu cuenta.";

const promotionCommercialReference = (promotionCode: string): string =>
  `PROMOTION:${promotionCode.toUpperCase()}`;

const maskEmail = (email: string): string => {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
};

const tryPersistPromotionAttribution = async (
  requestId: string,
  attribution: unknown,
): Promise<void> => {
  try {
    const sanitized = sanitizePublicPromotionRegistrationAttribution(attribution);
    if (!sanitized) {
      return;
    }
    const json = serializePromotionAttribution(sanitized);
    if (json.length > 2000) {
      return;
    }
    await companyRegistrationRequestRepository.setMarketingAttributionIfEmpty(requestId, json);
  } catch (error) {
    systemLogger.warn({
      module: "companies",
      event: "public_promotion_registration_attribution_persist_failed",
      message: "Failed to persist promotion registration attribution",
      error,
      metadata: { requestId },
    });
  }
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

const assertOperationalRegistration = async (): Promise<void> => {
  const { ready } = await publicPromotionRegistrationReadiness.assess();
  if (!ready) {
    throw new AppError(
      503,
      "PUBLIC_PROMOTION_REGISTRATION_UNAVAILABLE",
      "El registro promocional no está disponible en este entorno.",
    );
  }
};

const deliverVerificationEmail = async (input: {
  ownerEmail: string;
  verificationToken: string;
  requestId: string;
  promotionCode: string;
}): Promise<void> => {
  const baseUrl = publicTrialRegistrationConfig.verificationBaseUrl();
  if (!baseUrl) {
    throw new AppError(
      503,
      "PUBLIC_PROMOTION_EMAIL_NOT_CONFIGURED",
      "El registro promocional no está disponible en este entorno.",
    );
  }
  const verifyUrl = buildPublicPromotionVerificationUrl(
    baseUrl,
    input.verificationToken,
    input.requestId,
    input.promotionCode,
  );
  const result = await sendEmail({
    to: input.ownerEmail,
    subject: "Confirmá tu correo — promoción Dinamic Operations",
    text: `Recibimos tu solicitud de adhesión promocional. Abrí este enlace para activar tu empresa:\n${verifyUrl}`,
    html: `<p>Recibimos tu solicitud de adhesión promocional.</p><p><a href="${verifyUrl.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">Verificar correo</a></p>`,
  });
  if (!result.sent && env.NODE_ENV === "production") {
    throw new AppError(
      503,
      "PUBLIC_PROMOTION_EMAIL_DELIVERY_FAILED",
      "No pudimos enviar el correo de verificación. Intentá más tarde.",
    );
  }
};

const generateVerificationToken = (): string => randomBytes(32).toString("base64url");

const promotionReplayWindowMs = (): number =>
  (env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES ?? 0) * 60 * 1000;

const tryActivatedPromotionReplay = async (input: {
  registrationRequestId?: string;
  tokenHash: string;
}): Promise<{ requestId: string; companyId: string } | null> => {
  const windowMs = promotionReplayWindowMs();
  if (!input.registrationRequestId || windowMs <= 0) {
    return null;
  }
  const provisioned =
    await companyRegistrationRequestRepository.findProvisionedPromotionByIdAndTokenHash(
      input.registrationRequestId,
      input.tokenHash,
    );
  if (
    !provisioned?.trialProvisionedAt ||
    !provisioned.companyId ||
    Date.now() - new Date(provisioned.trialProvisionedAt).getTime() > windowMs
  ) {
    return null;
  }
  return { requestId: provisioned.id, companyId: provisioned.companyId };
};

const tryActivatedPromotionReplayFromProvisioned = (input: {
  requestId: string;
  companyId: string | null;
  trialProvisionedAt: string | null;
}): { requestId: string; companyId: string } | null => {
  const windowMs = promotionReplayWindowMs();
  if (windowMs <= 0 || !input.trialProvisionedAt || !input.companyId) {
    return null;
  }
  if (Date.now() - new Date(input.trialProvisionedAt).getTime() > windowMs) {
    return null;
  }
  return { requestId: input.requestId, companyId: input.companyId };
};

const isPendingVerificationExpired = (expiresAt: string | null | undefined): boolean =>
  Boolean(expiresAt && new Date(expiresAt).getTime() < Date.now());

const buildPromotionRequestDigest = (
  context: { promotionId: string; promotionCode: string },
  commercial: {
    companyName: string;
    defaultTimezone: string;
    taxIdNormalized: string | null;
    ownerName: string;
    ownerEmailNormalized: string;
    billingPlanId: string;
    billingPlanTierId: string;
    billingPlanPriceId: string;
    agreedAmount: string;
    currency: string;
    billingPeriod: CompanyRegistrationRequest["billingPeriod"];
    priceKind: CompanyRegistrationRequest["priceKind"];
    seatMin: number;
    seatMax: number | null;
  },
): string =>
  computePublicPromotionRegistrationDigest({
    promotionId: context.promotionId,
    promotionCode: context.promotionCode,
    companyName: commercial.companyName,
    defaultTimezone: commercial.defaultTimezone,
    taxIdNormalized: commercial.taxIdNormalized ?? "",
    ownerName: commercial.ownerName,
    ownerEmail: commercial.ownerEmailNormalized,
    billingPlanId: commercial.billingPlanId,
    billingPlanTierId: commercial.billingPlanTierId,
    billingPlanPriceId: commercial.billingPlanPriceId,
    amount: commercial.agreedAmount,
    currency: commercial.currency,
    billingPeriod: commercial.billingPeriod,
    priceKind: commercial.priceKind,
    seatMin: commercial.seatMin,
    seatMax: commercial.seatMax,
  });

const buildIncomingPromotionRequestDigest = (
  existing: CompanyRegistrationRequest,
  context: { promotionId: string; promotionCode: string },
  input: {
    company: { name: string; defaultTimezone: string; taxId?: string };
    owner: { name: string; email: string };
    taxIdNormalized: string | null;
    ownerEmailNormalized: string;
  },
): string =>
  buildPromotionRequestDigest(context, {
    companyName: input.company.name.trim(),
    defaultTimezone: input.company.defaultTimezone,
    taxIdNormalized: input.taxIdNormalized,
    ownerName: input.owner.name.trim(),
    ownerEmailNormalized: input.ownerEmailNormalized,
    billingPlanId: existing.billingPlanId,
    billingPlanTierId: existing.billingPlanTierId,
    billingPlanPriceId: existing.billingPlanPriceId,
    agreedAmount: existing.agreedAmount,
    currency: existing.currency,
    billingPeriod: existing.billingPeriod,
    priceKind: existing.priceKind,
    seatMin: existing.seatMin,
    seatMax: existing.seatMax,
  });

const readPromotionContextFromSnapshot = (
  snapshotRaw: string,
): { promotionId: string; promotionCode: string } | null => {
  try {
    const parsed = JSON.parse(snapshotRaw) as {
      promotionId?: string;
      promotionCode?: string;
    };
    if (!parsed.promotionId || !parsed.promotionCode) {
      return null;
    }
    return {
      promotionId: String(parsed.promotionId).toLowerCase(),
      promotionCode: String(parsed.promotionCode).toUpperCase(),
    };
  } catch {
    return null;
  }
};

export const publicCompanyRegistrationPromotionService = {
  async getOffer(promotionCode: string) {
    await assertOperationalRegistration();
    const resolved = await publicCommercialPromotionService.resolveForPublicRegistration({
      promotionCode,
    });
    return {
      promotion: resolved.promotion,
      planDisplayName: resolved.offer.planDisplayName,
      tierDisplayName: resolved.offer.tierDisplayName,
      amount: resolved.offer.agreedAmount,
      currency: resolved.offer.currency,
      billingPeriod: resolved.offer.billingPeriod,
      priceKind: resolved.offer.priceKind,
      seatMin: resolved.offer.seatMin,
      seatMax: resolved.offer.seatMax,
      validatedAt: resolved.offer.validatedAt.toISOString(),
    };
  },

  async submitRegistration(input: SubmitPublicPromotionRegistrationInput) {
    await assertOperationalRegistration();

    const ownerEmail = normalizeEmail(input.owner.email);
    if (input.companyWebsite.trim().length > 0) {
      return genericPendingResponse(ownerEmail);
    }

    const rawTaxId = input.company.taxId?.trim() ?? "";
    let taxIdNormalized: string | null = null;
    if (rawTaxId.length > 0) {
      if (!isValidArgentinaCuit(rawTaxId)) {
        throw new AppError(400, "PUBLIC_PROMOTION_REQUEST_INVALID", GENERIC_ACK_MESSAGE);
      }
      taxIdNormalized = normalizeArgentinaTaxId(rawTaxId);
    }
    const companyName = input.company.name.trim();
    const idempotencyKey = input.registrationRequestKey.trim();

    const existing = await companyRegistrationRequestRepository.findByIdempotencyKey(idempotencyKey);
    if (existing) {
      const context = readPromotionContextFromSnapshot(existing.commercialSnapshot);
      if (!context || existing.registrationFlow !== "COMMERCIAL_PROMOTION") {
        throw new AppError(409, "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT", "Clave de registro ya utilizada.");
      }
      const normalizedPromotionCode = input.promotionCode.trim().toUpperCase();
      if (normalizedPromotionCode !== context.promotionCode) {
        throw new AppError(409, "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT", "Clave de registro ya utilizada.");
      }
      const incomingDigest = buildIncomingPromotionRequestDigest(existing, context, {
        company: input.company,
        owner: input.owner,
        taxIdNormalized,
        ownerEmailNormalized: ownerEmail,
      });
      if (incomingDigest !== existing.requestDigest) {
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
        const rotated = await companyRegistrationRequestRepository.rotatePromotionVerificationToken(
          existing.id,
          {
            emailVerificationTokenHash: tokenHash,
            verificationTokenExpiresAt: tokenExpiresAt,
          },
        );
        if (rotated) {
          await deliverVerificationEmail({
            ownerEmail: existing.ownerEmailNormalized,
            verificationToken,
            requestId: existing.id,
            promotionCode: context.promotionCode,
          });
        }
      } catch {
        // Idempotent submit.
      }
      await tryPersistPromotionAttribution(existing.id, input.attribution);
      return {
        requestId: existing.id,
        status: "PENDING_EMAIL_VERIFICATION" as const,
        message: GENERIC_ACK_MESSAGE,
        ownerEmailMasked: maskEmail(existing.ownerEmailNormalized),
        promotionCode: context.promotionCode,
      };
    }

    const resolved = await publicCommercialPromotionService.resolveForPublicRegistration({
      promotionCode: input.promotionCode,
    });
    const validatedOffer = resolved.offer;

    const requestDigest = computePublicPromotionRegistrationDigest({
      promotionId: resolved.promotionId,
      promotionCode: resolved.promotion.promotionCode,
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

    const user = await userRepository.findByEmail(ownerEmail);
    if (user) {
      return genericPendingResponse(ownerEmail);
    }

    if (taxIdNormalized) {
      const provisionedConflict =
        await companyRegistrationRequestRepository.findProvisionedPromotionByTaxId(taxIdNormalized);
      if (provisionedConflict) {
        return genericPendingResponse(ownerEmail);
      }
    }

    const verificationToken = generateVerificationToken();
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const tokenExpiresAt = new Date(Date.now() + publicTrialRegistrationConfig.verificationTtlMs());
    const snapshot = JSON.stringify({
      kind: "COMMERCIAL_PROMOTION",
      promotionId: resolved.promotionId,
      promotionCode: resolved.promotion.promotionCode,
      promotionDisplayName: resolved.promotion.displayName,
      offer: validatedOffer,
      taxIdNormalized,
      submittedAt: new Date().toISOString(),
    });

    let created;
    try {
      created = await companyRegistrationRequestRepository.createCommercialPromotionPending({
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
      await deliverVerificationEmail({
        ownerEmail,
        verificationToken,
        requestId: created.id,
        promotionCode: resolved.promotion.promotionCode,
      });
    } catch {
      // persisted
    }

    await tryPersistPromotionAttribution(created.id, input.attribution);

    return {
      requestId: created.id,
      status: "PENDING_EMAIL_VERIFICATION" as const,
      message: GENERIC_ACK_MESSAGE,
      ownerEmailMasked: maskEmail(ownerEmail),
      promotionCode: resolved.promotion.promotionCode,
    };
  },

  async getVerificationContext(input: { verificationToken: string; registrationRequestId?: string }) {
    await assertOperationalRegistration();
    const tokenHash = hashTrialVerificationToken(input.verificationToken);
    const activated = await tryActivatedPromotionReplay({
      registrationRequestId: input.registrationRequestId,
      tokenHash,
    });
    if (activated) {
      return {
        requestId: activated.requestId,
        promotionCode: null,
        alreadyProvisioned: true as const,
        companyId: activated.companyId,
      };
    }
    const pending =
      await companyRegistrationRequestRepository.findPendingPromotionByVerificationTokenHash(
        tokenHash,
        input.registrationRequestId,
      );
    if (!pending) {
      throw new AppError(404, "PUBLIC_PROMOTION_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
    }
    if (isPendingVerificationExpired(pending.emailVerificationTokenExpiresAt)) {
      throw new AppError(410, "PUBLIC_PROMOTION_VERIFICATION_EXPIRED", GENERIC_ACK_MESSAGE);
    }
    const context = readPromotionContextFromSnapshot(pending.commercialSnapshot);
    if (!context) {
      throw new AppError(404, "PUBLIC_PROMOTION_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
    }
    return {
      requestId: pending.id,
      promotionCode: context.promotionCode,
      alreadyProvisioned: false as const,
    };
  },

  async resendVerification(input: { email: string; registrationRequestId?: string }) {
    await assertOperationalRegistration();
    const ownerEmail = normalizeEmail(input.email);
    const pending = await companyRegistrationRequestRepository.findPendingPromotionByOwnerEmail(
      ownerEmail,
      input.registrationRequestId,
    );
    if (!pending) {
      return { message: GENERIC_ACK_MESSAGE };
    }
    const verificationToken = generateVerificationToken();
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const tokenExpiresAt = new Date(Date.now() + publicTrialRegistrationConfig.verificationTtlMs());
    const context = readPromotionContextFromSnapshot(pending.commercialSnapshot);
    if (!context) {
      return { message: GENERIC_ACK_MESSAGE };
    }
    const rotated = await companyRegistrationRequestRepository.rotatePromotionVerificationToken(pending.id, {
      emailVerificationTokenHash: tokenHash,
      verificationTokenExpiresAt: tokenExpiresAt,
    });
    if (!rotated) {
      return { message: GENERIC_ACK_MESSAGE };
    }
    try {
      await deliverVerificationEmail({
        ownerEmail: pending.ownerEmailNormalized,
        verificationToken,
        requestId: pending.id,
        promotionCode: context.promotionCode,
      });
    } catch {
      // hidden
    }
    return { message: GENERIC_ACK_MESSAGE };
  },

  async verifyAndProvision(input: {
    verificationToken: string;
    registrationRequestId?: string;
    owner: { password: string; passwordConfirmation: string };
  }) {
    await assertOperationalRegistration();
    if (input.owner.password !== input.owner.passwordConfirmation) {
      throw new AppError(400, "PASSWORD_MISMATCH", "La confirmación de contraseña no coincide.");
    }
    assertPasswordPolicy(input.owner.password);
    const passwordHash = await hashPassword(input.owner.password);
    const tokenHash = hashTrialVerificationToken(input.verificationToken);

    const activatedReplay = await tryActivatedPromotionReplay({
      registrationRequestId: input.registrationRequestId,
      tokenHash,
    });
    if (activatedReplay) {
      return {
        requestId: activatedReplay.requestId,
        status: "ACTIVATED" as const,
        companyId: activatedReplay.companyId,
        message: "Tu empresa ya está activa.",
      };
    }

    const request =
      await companyRegistrationRequestRepository.findPendingPromotionByVerificationTokenHash(
        tokenHash,
        input.registrationRequestId,
      );

    if (!request) {
      throw new AppError(404, "PUBLIC_PROMOTION_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
    }

    const promotionContext = readPromotionContextFromSnapshot(request.commercialSnapshot);
    if (!promotionContext) {
      throw new AppError(404, "PUBLIC_PROMOTION_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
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
      if (!locked || locked.registrationFlow !== "COMMERCIAL_PROMOTION") {
        throw new AppError(404, "PUBLIC_PROMOTION_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
      }
      if (
        !locked.emailVerificationTokenHash ||
        !hashesEqual(locked.emailVerificationTokenHash, tokenHash)
      ) {
        throw new AppError(404, "PUBLIC_PROMOTION_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
      }
      const lockedActivatedReplay = tryActivatedPromotionReplayFromProvisioned({
        requestId: locked.id,
        companyId: locked.companyId,
        trialProvisionedAt: locked.trialProvisionedAt,
      });
      if (lockedActivatedReplay) {
        await transaction.commit();
        return {
          requestId: lockedActivatedReplay.requestId,
          status: "ACTIVATED" as const,
          companyId: lockedActivatedReplay.companyId,
          message: "Tu empresa ya está activa.",
        };
      }
      if (locked.trialProvisionedAt || locked.companyId) {
        throw new AppError(404, "PUBLIC_PROMOTION_VERIFICATION_INVALID", GENERIC_ACK_MESSAGE);
      }
      if (locked.status !== "PENDING_EMAIL_VERIFICATION") {
        throw new AppError(409, "PUBLIC_PROMOTION_NOT_PENDING", GENERIC_ACK_MESSAGE);
      }
      if (
        locked.emailVerificationTokenExpiresAt &&
        new Date(locked.emailVerificationTokenExpiresAt).getTime() < Date.now()
      ) {
        throw new AppError(410, "PUBLIC_PROMOTION_VERIFICATION_EXPIRED", GENERIC_ACK_MESSAGE);
      }

      if (locked.taxIdNormalized) {
        await acquireTransactionAppLock(transaction, {
          resource: publicTrialRegistrationTaxLockResource(locked.taxIdNormalized),
        });
        const taxConflict =
          await companyRegistrationRequestRepository.findProvisionedPromotionByTaxIdInTransaction(
            transaction,
            locked.taxIdNormalized,
            locked.id,
          );
        if (taxConflict) {
          throw new AppError(409, "PUBLIC_PROMOTION_CUIT_ALREADY_USED", GENERIC_ACK_MESSAGE);
        }
      }

      const existingCompany = await companyRepository.findByName(locked.companyName);
      if (existingCompany) {
        throw new AppError(409, "PUBLIC_REGISTRATION_COMPANY_EXISTS", GENERIC_ACK_MESSAGE);
      }

      const activePromotion = await billingCommercialPromotionRepository.findById(
        promotionContext.promotionId,
        transaction,
        false,
      );
      if (!activePromotion || activePromotion.status !== "ACTIVE" || !activePromotion.publicWebsiteEnabled) {
        throw new AppError(
          400,
          "PUBLIC_PROMOTION_UNAVAILABLE",
          "La promoción ya no está disponible. Solicitá una nueva adhesión.",
        );
      }
      assertPromotionRegistrationOfferMatchesActive({
        storedCurrency: locked.currency,
        storedAgreedAmount: locked.agreedAmount,
        activeReferenceCurrency: activePromotion.referenceCurrency,
        activeReferenceMonthlyAmount: activePromotion.referenceMonthlyAmount,
      });

      const actorUserId =
        env.PUBLIC_REGISTRATION_ACTOR_USER_ID ??
        (await userRepository.findFirstActivePlatformAdmin())?.id;
      if (!actorUserId) {
        throw new AppError(503, "PUBLIC_REGISTRATION_ACTOR_UNAVAILABLE", GENERIC_ACK_MESSAGE);
      }

      const registeredAt = new Date();
      const effectiveStartOn = promotionEffectiveStartOnFromInstant(registeredAt);
      const calendarStartAt = promotionCalendarStartInstant(effectiveStartOn);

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
        effectiveFrom: calendarStartAt,
        effectiveTo: null,
        enlistedTransaction: transaction,
        assumeCompanyLockHeld: true,
        initialTerms: {
          agreedAmount: locked.agreedAmount,
          currency: locked.currency,
          billingPeriod: locked.billingPeriod,
          priceKind: locked.priceKind,
          billingPlanPriceId: locked.billingPlanPriceId,
          seatMin: locked.seatMin,
          seatMax: locked.seatMax,
          effectiveFrom: calendarStartAt,
          effectiveTo: null,
          contractKind: "STANDARD_PAID",
          commercialReference: promotionCommercialReference(promotionContext.promotionCode),
        },
      });

      await billingCommercialPromotionService.createAdhesion({
        companyId: provisioned.company.id,
        promotionId: promotionContext.promotionId,
        billingSubscriptionId: subscription.id,
        effectiveStartOn,
        registeredAt,
        actorUserId,
        idempotencyKey: derivePromotionAdhesionIdempotencyKey("promo-reg", [locked.idempotencyKey]),
        referenceNow: registeredAt,
        enlistedTransaction: transaction,
        requirePublicWebsite: true,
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
        emailVerifiedAt: registeredAt,
        trialProvisionedAt: registeredAt,
      });

      await transaction.commit();

      try {
        companyLocationZoneDefaultsService.scheduleGeocodingBackfillForCompany(provisioned.company.id);
      } catch {
        // post-commit
      }
      try {
        if (provisioned.invitation && provisioned.rawToken) {
          await userInvitationService.deliverEmail(provisioned.invitation.id, provisioned.rawToken);
        }
      } catch {
        // post-commit
      }

      return {
        requestId: locked.id,
        status: "ACTIVATED" as const,
        companyId: provisioned.company.id,
        message: "¡Listo! Tu empresa quedó activa con la promoción. El primer mes es sin compromiso.",
        promotionCode: promotionContext.promotionCode,
        effectiveStartOn,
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