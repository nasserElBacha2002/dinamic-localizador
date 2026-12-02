import sql from "mssql";
import { ALL_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import { env } from "../../config/env";
import { publicCommercialCheckoutConfig } from "../../config/public-commercial-checkout";
import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { PublicCompanyRegistrationCheckoutInput } from "../../schemas/public-company-registration.schema";
import { billingSubscriptionService } from "../billing/billing-subscription.service";
import { publicCommercialOfferValidator } from "../../utils/billing/public-commercial-offer";
import { assertConfirmedCommercialReviewMatches } from "../../utils/companies/public-registration-offer-confirmation";
import {
  computePublicRegistrationDigestFromConfirmedReview,
} from "../../utils/companies/public-registration-idempotency";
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

export type PublicCompanyRegistrationCheckoutResult = {
  requestId: string;
  status: "ACTIVATED" | "REJECTED" | "CANCELLED";
  message: string;
  companyId?: string;
  ownerInvitationId?: string;
  ownerEmailMasked?: string;
  pendingSteps?: string[];
  emailVerificationSent?: boolean;
};

type InFlightEntry = {
  digest: string;
  promise: Promise<PublicCompanyRegistrationCheckoutResult>;
};

const inFlightByKey = new Map<string, InFlightEntry>();

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

const activatedPendingSteps = [
  "Revisá tu bandeja de entrada (y spam) para el correo de confirmación.",
  "Abrí el enlace del correo para verificar tu identidad y activar la empresa.",
  "Iniciá sesión con el email y la contraseña que elegiste al registrarte.",
];

const statusMessage = (outcome: SimulatedCheckoutOutcome, companyName: string): string => {
  if (outcome === "APPROVED") {
    return `Activamos ${companyName}. Confirmá tu correo para habilitar el acceso e iniciar sesión.`;
  }
  if (outcome === "REJECTED") {
    return "La compra simulada fue rechazada. No se creó ninguna empresa.";
  }
  return "La compra simulada fue cancelada. No se creó ninguna empresa.";
};

const toReplayResponse = (row: Awaited<ReturnType<typeof companyRegistrationRequestRepository.findByIdempotencyKey>>): PublicCompanyRegistrationCheckoutResult => {
  if (!row) {
    throw new AppError(500, "PUBLIC_REGISTRATION_REPLAY_MISSING", "No se pudo recuperar el resultado del registro.");
  }
  const outcome = row.simulationOutcome ?? "REJECTED";
  const status =
    row.status === "ACTIVATED"
      ? "ACTIVATED"
      : row.status === "CANCELLED"
        ? "CANCELLED"
        : "REJECTED";
  const activated = status === "ACTIVATED";
  return {
    requestId: row.id,
    status,
    message: statusMessage(outcome === "APPROVED" ? "APPROVED" : outcome, row.companyName),
    companyId: row.companyId ?? undefined,
    ownerEmailMasked: activated ? maskEmail(row.ownerEmailNormalized) : undefined,
    pendingSteps: activated ? activatedPendingSteps : undefined,
  };
};

const assertSimulationEnabled = (): void => {
  if (!publicCommercialCheckoutConfig.isSimulationEnabled()) {
    throw new AppError(
      503,
      "PUBLIC_CHECKOUT_SIMULATION_DISABLED",
      "El checkout público no está disponible en este entorno.",
    );
  }
};

const assertNotPlatformPrivilegeEscalation = async (email: string): Promise<void> => {
  const user = await userRepository.findByEmail(email);
  if (user?.isPlatformAdmin) {
    throw new AppError(
      403,
      "PUBLIC_REGISTRATION_FORBIDDEN",
      "No podés solicitar un alta pública con este correo.",
    );
  }
  if (user) {
    throw new AppError(
      409,
      "PUBLIC_REGISTRATION_EMAIL_IN_USE",
      "Ya existe una cuenta con este correo. Iniciá sesión o usá otro email.",
    );
  }
};

const resolveRegistrationActorUserId = async (): Promise<string> => {
  if (env.PUBLIC_REGISTRATION_ACTOR_USER_ID) {
    return env.PUBLIC_REGISTRATION_ACTOR_USER_ID;
  }
  const platformAdmin = await userRepository.findFirstActivePlatformAdmin();
  if (!platformAdmin) {
    throw new AppError(
      503,
      "PUBLIC_REGISTRATION_ACTOR_UNAVAILABLE",
      "No hay un actor de plataforma disponible para completar el alta.",
    );
  }
  return platformAdmin.id;
};

const assertIdempotencyReplay = (
  existing: Awaited<ReturnType<typeof companyRegistrationRequestRepository.findByIdempotencyKey>>,
  digest: string,
): PublicCompanyRegistrationCheckoutResult | null => {
  if (!existing) {
    return null;
  }
  if (existing.requestDigest !== digest) {
    throw new AppError(
      409,
      "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
      "La clave de registro ya fue usada con otras condiciones comerciales.",
    );
  }
  return toReplayResponse(existing);
};

export const publicCompanyRegistrationCheckoutService = {
  isSimulationEnabled(): boolean {
    return publicCommercialCheckoutConfig.isSimulationEnabled();
  },

  async checkout(input: PublicCompanyRegistrationCheckoutInput): Promise<PublicCompanyRegistrationCheckoutResult> {
    assertSimulationEnabled();

    if (input.companyWebsite.trim().length > 0) {
      return {
        requestId: "00000000-0000-4000-8000-000000000000",
        status: "CANCELLED",
        message: statusMessage("CANCELLED", input.company.name),
      };
    }

    const idempotencyKey = input.registrationRequestKey.trim();
    const ownerEmail = normalizeEmail(input.owner.email);
    const companyName = input.company.name.trim();

    const requestDigest = computePublicRegistrationDigestFromConfirmedReview({
      companyName,
      defaultTimezone: input.company.defaultTimezone,
      ownerName: input.owner.name.trim(),
      ownerEmail,
      confirmedCommercialReview: input.confirmedCommercialReview,
      simulationOutcome: input.simulationOutcome,
    });

    const existingBeforeOffer = await companyRegistrationRequestRepository.findByIdempotencyKey(
      idempotencyKey,
    );
    const replayBeforeOffer = assertIdempotencyReplay(existingBeforeOffer, requestDigest);
    if (replayBeforeOffer) {
      return replayBeforeOffer;
    }

    const inFlight = inFlightByKey.get(idempotencyKey);
    if (inFlight) {
      if (inFlight.digest !== requestDigest) {
        throw new AppError(
          409,
          "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
          "La clave de registro ya fue usada con otras condiciones comerciales.",
        );
      }
      return inFlight.promise;
    }

    const run = async (): Promise<PublicCompanyRegistrationCheckoutResult> => {
      if (input.owner.password !== input.owner.passwordConfirmation) {
        throw new AppError(400, "PASSWORD_MISMATCH", "La confirmación de contraseña no coincide.");
      }
      assertPasswordPolicy(input.owner.password);

      const serverValidatedAt = new Date();
      const validatedOffer = await publicCommercialOfferValidator.validatePublicCommercialOfferSelection({
        billingPlanId: input.commercialSelection.billingPlanId,
        billingPlanTierId: input.commercialSelection.billingPlanTierId,
        billingPlanPriceId: input.commercialSelection.billingPlanPriceId,
        at: serverValidatedAt,
      });

      assertConfirmedCommercialReviewMatches(validatedOffer, input.confirmedCommercialReview);

      await assertNotPlatformPrivilegeEscalation(ownerEmail);

      const existingCompany = await companyRepository.findByName(companyName);
      if (existingCompany) {
        throw new AppError(
          409,
          "PUBLIC_REGISTRATION_COMPANY_EXISTS",
          "Ya existe una empresa con ese nombre.",
        );
      }

      const snapshot = JSON.stringify({
        offer: {
          ...validatedOffer,
          validatedAt: validatedOffer.validatedAt.toISOString(),
        },
        confirmed: input.confirmedCommercialReview,
        submitted: {
          companyName,
          defaultTimezone: input.company.defaultTimezone,
          ownerName: input.owner.name.trim(),
          ownerEmail,
          simulationOutcome: input.simulationOutcome,
        },
      });

      const pool = getPool();
      const transaction = new sql.Transaction(pool);

      try {
        await transaction.begin();
        await acquireTransactionAppLock(transaction, {
          resource: publicCompanyRegistrationLockResource(idempotencyKey),
        });

        const raced = assertIdempotencyReplay(
          await companyRegistrationRequestRepository.findByIdempotencyKey(idempotencyKey, transaction),
          requestDigest,
        );
        if (raced) {
          await transaction.commit();
          return raced;
        }

        if (input.simulationOutcome === "REJECTED" || input.simulationOutcome === "CANCELLED") {
          const created = await companyRegistrationRequestRepository.create(
            {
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
              simulationOutcome: input.simulationOutcome,
              offerValidatedAt: validatedOffer.validatedAt,
              status: input.simulationOutcome === "CANCELLED" ? "CANCELLED" : "REJECTED",
            },
            transaction,
          );
          await transaction.commit();
          return {
            requestId: created.id,
            status: input.simulationOutcome === "CANCELLED" ? "CANCELLED" : "REJECTED",
            message: statusMessage(input.simulationOutcome, companyName),
          };
        }

        const actorUserId = await resolveRegistrationActorUserId();
        const passwordHash = await hashPassword(input.owner.password);
        const effectiveFrom = validatedOffer.validatedAt;

        const provisioned = await createCompanyWithinTransaction(
          transaction,
          {
            name: companyName,
            defaultTimezone: input.company.defaultTimezone,
            status: "ACTIVE",
            modules: [...ALL_COMPANY_MODULE_KEYS],
            owner: {
              name: input.owner.name.trim(),
              email: ownerEmail,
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
          billingPlanId: validatedOffer.billingPlanId,
          billingPlanTierId: validatedOffer.billingPlanTierId,
          effectiveFrom,
          enlistedTransaction: transaction,
          initialTerms: {
            agreedAmount: validatedOffer.agreedAmount,
            currency: validatedOffer.currency,
            billingPeriod: validatedOffer.billingPeriod,
            priceKind: validatedOffer.priceKind,
            billingPlanPriceId: validatedOffer.billingPlanPriceId,
            seatMin: validatedOffer.seatMin,
            seatMax: validatedOffer.seatMax,
            effectiveFrom,
          },
        });

        const created = await companyRegistrationRequestRepository.create(
          {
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
            simulationOutcome: "APPROVED",
            offerValidatedAt: validatedOffer.validatedAt,
            status: "ACTIVATED",
            companyId: provisioned.company.id,
            billingSubscriptionId: subscription.id,
          },
          transaction,
        );

        await transaction.commit();

        companyLocationZoneDefaultsService.scheduleGeocodingBackfillForCompany(provisioned.company.id);
        const emailResult = await userInvitationService.deliverEmail(
          provisioned.invitation.id,
          provisioned.rawToken,
        );

        return {
          requestId: created.id,
          status: "ACTIVATED",
          message: statusMessage("APPROVED", companyName),
          companyId: provisioned.company.id,
          ownerInvitationId: provisioned.invitation.id,
          ownerEmailMasked: maskEmail(ownerEmail),
          pendingSteps: activatedPendingSteps,
          emailVerificationSent: emailResult.sent,
        };
      } catch (error) {
        try {
          await transaction.rollback();
        } catch {
          // preserve root error
        }
        if (isDuplicateKeyError(error)) {
          const raced = assertIdempotencyReplay(
            await companyRegistrationRequestRepository.findByIdempotencyKey(idempotencyKey),
            requestDigest,
          );
          if (raced) {
            return raced;
          }
        }
        throw error;
      }
    };

    const promise = run().finally(() => {
      inFlightByKey.delete(idempotencyKey);
    });
    inFlightByKey.set(idempotencyKey, { digest: requestDigest, promise });
    return promise;
  },
};