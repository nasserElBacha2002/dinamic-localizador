import sql from "mssql";
import { ALL_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import { billingFinancialBankTransferConfig } from "../../config/billing-financial-bank-transfer";
import { env } from "../../config/env";
import { publicCommercialCheckoutConfig } from "../../config/public-commercial-checkout";
import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import type { PublicRegistrationCheckoutChannel } from "../../constants/public-registration-checkout-channel";
import type { CompanyRegistrationFlow } from "../../types/company-registration-request";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type { PublicCompanyRegistrationCheckoutInput } from "../../schemas/public-company-registration.schema";
import { billingFinancialObligationService } from "../billing/billing-financial-obligation.service";
import { billingFinancialNotificationService } from "../billing/billing-financial-notification.service";
import { billingPolicyService } from "../billing/billing-policy.service";
import { billingSubscriptionService } from "../billing/billing-subscription.service";
import { publicCommercialOfferValidator } from "../../utils/billing/public-commercial-offer";
import { assertConfirmedCommercialReviewMatches } from "../../utils/companies/public-registration-offer-confirmation";
import {
  buildRegistrationInitialObligationSchedule,
  shouldGenerateRegistrationInitialObligation,
} from "../../utils/companies/public-registration-initial-obligation";
import {
  computePublicRegistrationDigestCandidatesFromConfirmedReview,
} from "../../utils/companies/public-registration-idempotency";
import {
  parseRegistrationCommercialSnapshot,
  readInitialObligationDueAtFromRequest,
} from "../../utils/companies/public-registration-request-snapshot";
import { assertIncomingRegistrationMatchesStoredConditions } from "../../utils/companies/public-registration-replay-conditions";
import { quantizeToSqlDecimal18_6 } from "../../utils/billing/commercial-benefit-decimal";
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
  initialObligationDueAt?: string;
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

const simulationStatusMessage = (
  outcome: SimulatedCheckoutOutcome,
  companyName: string,
): string => {
  if (outcome === "APPROVED") {
    return `Activamos ${companyName}. Confirmá tu correo para habilitar el acceso e iniciar sesión.`;
  }
  if (outcome === "REJECTED") {
    return "La compra simulada fue rechazada. No se creó ninguna empresa.";
  }
  return "La compra simulada fue cancelada. No se creó ninguna empresa.";
};

const bankTransferActivatedMessage = (companyName: string): string =>
  `Activamos ${companyName}. Confirmá tu correo para habilitar el acceso. Recordá abonar por transferencia dentro del plazo indicado.`;

const resolveRegistrationFlow = (channel: PublicRegistrationCheckoutChannel): CompanyRegistrationFlow =>
  channel === "BANK_TRANSFER" ? "CHECKOUT_BANK_TRANSFER" : "CHECKOUT_SIMULATION";

const resolveServerCheckoutChannel = (): PublicRegistrationCheckoutChannel => {
  const modality = publicCommercialCheckoutConfig.resolvePaymentModality();
  if (modality === "SIMULATION") {
    return "CHECKOUT_SIMULATION";
  }
  if (modality === "BANK_TRANSFER") {
    return "BANK_TRANSFER";
  }
  throw new AppError(
    503,
    "PUBLIC_CHECKOUT_DISABLED",
    "El checkout público no está disponible en este entorno.",
  );
};

const toReplayResponse = (
  row: Awaited<ReturnType<typeof companyRegistrationRequestRepository.findByIdempotencyKey>>,
): PublicCompanyRegistrationCheckoutResult => {
  if (!row) {
    throw new AppError(500, "PUBLIC_REGISTRATION_REPLAY_MISSING", "No se pudo recuperar el resultado del registro.");
  }
  const activated = row.status === "ACTIVATED";
  if (activated) {
    return {
      requestId: row.id,
      status: "ACTIVATED",
      message:
        row.registrationFlow === "CHECKOUT_BANK_TRANSFER"
          ? bankTransferActivatedMessage(row.companyName)
          : simulationStatusMessage(row.simulationOutcome ?? "APPROVED", row.companyName),
      companyId: row.companyId ?? undefined,
      ownerEmailMasked: maskEmail(row.ownerEmailNormalized),
      pendingSteps: activatedPendingSteps,
      initialObligationDueAt: readInitialObligationDueAtFromRequest(row),
    };
  }
  const status =
    row.status === "CANCELLED"
      ? "CANCELLED"
      : "REJECTED";
  const outcome = row.simulationOutcome ?? "REJECTED";
  return {
    requestId: row.id,
    status,
    message: simulationStatusMessage(outcome === "APPROVED" ? "APPROVED" : outcome, row.companyName),
  };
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

const resolveStoredIdempotentReplay = (
  existing: Awaited<ReturnType<typeof companyRegistrationRequestRepository.findByIdempotencyKey>>,
  input: PublicCompanyRegistrationCheckoutInput,
): PublicCompanyRegistrationCheckoutResult => {
  if (!existing) {
    throw new AppError(500, "PUBLIC_REGISTRATION_REPLAY_MISSING", "No se pudo recuperar el resultado del registro.");
  }
  assertIncomingRegistrationMatchesStoredConditions(existing, input);
  return toReplayResponse(existing);
};

const assertIdempotencyReplay = (
  existing: Awaited<ReturnType<typeof companyRegistrationRequestRepository.findByIdempotencyKey>>,
  digestCandidates: string[],
  input?: PublicCompanyRegistrationCheckoutInput,
): PublicCompanyRegistrationCheckoutResult | null => {
  if (!existing) {
    return null;
  }
  if (input) {
    return resolveStoredIdempotentReplay(existing, input);
  }
  if (!digestCandidates.includes(existing.requestDigest)) {
    throw new AppError(
      409,
      "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
      "La clave de registro ya fue usada con otras condiciones comerciales.",
    );
  }
  return toReplayResponse(existing);
};

const activatePaidRegistration = async (input: {
  transaction: sql.Transaction;
  companyName: string;
  defaultTimezone: string;
  ownerName: string;
  ownerEmail: string;
  ownerPassword: string;
  validatedOffer: Awaited<ReturnType<typeof publicCommercialOfferValidator.validatePublicCommercialOfferSelection>>;
  snapshot: string;
  idempotencyKey: string;
  requestDigest: string;
  registrationFlow: CompanyRegistrationFlow;
  simulationOutcome: SimulatedCheckoutOutcome | null;
  generateInitialFinancialObligation: boolean;
}): Promise<{
  created: Awaited<ReturnType<typeof companyRegistrationRequestRepository.create>>;
  provisioned: Awaited<ReturnType<typeof createCompanyWithinTransaction>>;
  initialObligationDueAt?: Date;
}> => {
  const actorUserId = await resolveRegistrationActorUserId();
  const passwordHash = await hashPassword(input.ownerPassword);
  const effectiveFrom = input.validatedOffer.validatedAt;

  const provisioned = await createCompanyWithinTransaction(
    input.transaction,
    {
      name: input.companyName,
      defaultTimezone: input.defaultTimezone,
      status: "ACTIVE",
      modules: [...ALL_COMPANY_MODULE_KEYS],
      owner: {
        name: input.ownerName,
        email: input.ownerEmail,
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
    billingPlanId: input.validatedOffer.billingPlanId,
    billingPlanTierId: input.validatedOffer.billingPlanTierId,
    effectiveFrom,
    enlistedTransaction: input.transaction,
    initialTerms: {
      agreedAmount: input.validatedOffer.agreedAmount,
      currency: input.validatedOffer.currency,
      billingPeriod: input.validatedOffer.billingPeriod,
      priceKind: input.validatedOffer.priceKind,
      billingPlanPriceId: input.validatedOffer.billingPlanPriceId,
      seatMin: input.validatedOffer.seatMin,
      seatMax: input.validatedOffer.seatMax,
      effectiveFrom,
    },
  });

  const initialTerm = [...subscription.terms].sort(
    (left, right) => new Date(left.effectiveFrom).getTime() - new Date(right.effectiveFrom).getTime(),
  )[0];
  if (!initialTerm) {
    throw new AppError(
      500,
      "PUBLIC_REGISTRATION_TERM_MISSING",
      "No se pudo determinar la condición contractual inicial.",
    );
  }

  const policy = await billingPolicyService.getCompanyBillingPolicyInTransaction(
    input.transaction,
    provisioned.company.id,
    effectiveFrom,
  );
  let initialObligationDueAt: Date | undefined;
  if (
    input.generateInitialFinancialObligation &&
    shouldGenerateRegistrationInitialObligation({
      policy,
      term: initialTerm,
    })
  ) {
    const schedule = buildRegistrationInitialObligationSchedule({
      term: initialTerm,
      billingPeriod: input.validatedOffer.billingPeriod,
    });
    const obligationResult = await billingFinancialObligationService.generateFinancialObligation({
      companyId: provisioned.company.id,
      billingSubscriptionId: subscription.id,
      billingSubscriptionTermId: schedule.billingSubscriptionTermId,
      contractPeriodStart: schedule.contractPeriodStart,
      contractPeriodEnd: schedule.contractPeriodEnd,
      dueAt: schedule.dueAt,
      referenceNow: effectiveFrom,
      createdByUserId: actorUserId,
      enlistedTransaction: input.transaction,
    });
    if (!obligationResult.idempotentReplay) {
      await billingFinancialNotificationService.enqueuePaidContractConfirmationInTransaction(
        input.transaction,
        {
          companyId: provisioned.company.id,
          obligation: obligationResult.obligation,
          scheduledAt: effectiveFrom,
        },
      );
    }
    initialObligationDueAt = schedule.dueAt;
  }

  const agreedAmount = quantizeToSqlDecimal18_6(input.validatedOffer.agreedAmount);

  let commercialSnapshot = input.snapshot;
  if (initialObligationDueAt) {
    const parsedSnapshot = parseRegistrationCommercialSnapshot(input.snapshot);
    if (parsedSnapshot?.acceptedContract) {
      parsedSnapshot.acceptedContract.initialObligationDueAt = initialObligationDueAt.toISOString();
      commercialSnapshot = JSON.stringify(parsedSnapshot);
    }
  }

  const created = await companyRegistrationRequestRepository.create(
    {
      companyName: input.companyName,
      defaultTimezone: input.defaultTimezone,
      ownerName: input.ownerName,
      ownerEmailNormalized: input.ownerEmail,
      billingPlanId: input.validatedOffer.billingPlanId,
      billingPlanTierId: input.validatedOffer.billingPlanTierId,
      billingPlanPriceId: input.validatedOffer.billingPlanPriceId,
      agreedAmount,
      currency: input.validatedOffer.currency,
      billingPeriod: input.validatedOffer.billingPeriod,
      priceKind: input.validatedOffer.priceKind,
      seatMin: input.validatedOffer.seatMin,
      seatMax: input.validatedOffer.seatMax,
      commercialSnapshot,
      idempotencyKey: input.idempotencyKey,
      requestDigest: input.requestDigest,
      simulationOutcome: input.simulationOutcome,
      offerValidatedAt: input.validatedOffer.validatedAt,
      status: "ACTIVATED",
      registrationFlow: input.registrationFlow,
      companyId: provisioned.company.id,
      billingSubscriptionId: subscription.id,
    },
    input.transaction,
  );

  return { created, provisioned, initialObligationDueAt };
};

export const publicCompanyRegistrationCheckoutService = {
  isSimulationEnabled(): boolean {
    return publicCommercialCheckoutConfig.isSimulationEnabled();
  },

  async checkout(input: PublicCompanyRegistrationCheckoutInput): Promise<PublicCompanyRegistrationCheckoutResult> {
    if (input.companyWebsite.trim().length > 0) {
      return {
        requestId: "00000000-0000-4000-8000-000000000000",
        status: "CANCELLED",
        message: simulationStatusMessage("CANCELLED", input.company.name),
      };
    }

    const idempotencyKey = input.registrationRequestKey.trim();
    const ownerEmail = normalizeEmail(input.owner.email);
    const companyName = input.company.name.trim();

    const existingBeforeOffer = await companyRegistrationRequestRepository.findByIdempotencyKey(
      idempotencyKey,
    );
    if (existingBeforeOffer) {
      return resolveStoredIdempotentReplay(existingBeforeOffer, input);
    }

    const checkoutChannel = resolveServerCheckoutChannel();
    const registrationFlow = resolveRegistrationFlow(checkoutChannel);
    const termsFingerprint =
      checkoutChannel === "BANK_TRANSFER"
        ? billingFinancialBankTransferConfig.computeConfigurationFingerprint()
        : null;

    if (
      input.checkoutChannel &&
      input.checkoutChannel !== checkoutChannel
    ) {
      throw new AppError(
        409,
        "PUBLIC_CHECKOUT_CHANNEL_UNAVAILABLE",
        "El canal de checkout seleccionado no está disponible en este entorno.",
      );
    }

    if (checkoutChannel === "BANK_TRANSFER") {
      billingFinancialBankTransferConfig.assertBankTransferReady();
      if (input.acceptedRegistrationTerms !== true) {
        throw new AppError(
          400,
          "PUBLIC_REGISTRATION_TERMS_REQUIRED",
          "Debés aceptar los términos comerciales para continuar.",
        );
      }
      if (input.acceptedRegistrationTermsVersion !== termsFingerprint) {
        throw new AppError(
          409,
          "PUBLIC_REGISTRATION_TERMS_OUTDATED",
          "Los términos o condiciones de pago cambiaron. Revisá el checkout nuevamente.",
        );
      }
    }

    if (checkoutChannel === "CHECKOUT_SIMULATION") {
      if (!input.simulationOutcome) {
        throw new AppError(
          400,
          "PUBLIC_CHECKOUT_SIMULATION_OUTCOME_REQUIRED",
          "Indicá el resultado de la simulación de checkout.",
        );
      }
    }

    const simulationOutcome =
      checkoutChannel === "CHECKOUT_SIMULATION" ? input.simulationOutcome ?? null : null;

    const digestCandidates = computePublicRegistrationDigestCandidatesFromConfirmedReview({
      companyName,
      defaultTimezone: input.company.defaultTimezone,
      ownerName: input.owner.name.trim(),
      ownerEmail,
      confirmedCommercialReview: input.confirmedCommercialReview,
      checkoutChannel,
      simulationOutcome,
      registrationTermsFingerprint: termsFingerprint,
    });
    const requestDigest = digestCandidates[0]!;

    const inFlight = inFlightByKey.get(idempotencyKey);
    if (inFlight) {
      if (!digestCandidates.includes(inFlight.digest)) {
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

      if (checkoutChannel === "BANK_TRANSFER") {
        billingFinancialBankTransferConfig.getBankInstructionsForCurrency(validatedOffer.currency);
      }

      await assertNotPlatformPrivilegeEscalation(ownerEmail);

      const existingCompany = await companyRepository.findByName(companyName);
      if (existingCompany) {
        throw new AppError(
          409,
          "PUBLIC_REGISTRATION_COMPANY_EXISTS",
          "Ya existe una empresa con ese nombre.",
        );
      }

      const registrationTermsText =
        checkoutChannel === "BANK_TRANSFER"
          ? billingFinancialBankTransferConfig.getRegistrationTermsText()
          : undefined;
      const snapshot = JSON.stringify({
        offer: {
          ...validatedOffer,
          agreedAmount: quantizeToSqlDecimal18_6(validatedOffer.agreedAmount),
          validatedAt: validatedOffer.validatedAt.toISOString(),
        },
        confirmed: {
          ...input.confirmedCommercialReview,
          amount: quantizeToSqlDecimal18_6(input.confirmedCommercialReview.amount),
        },
        submitted: {
          companyName,
          defaultTimezone: input.company.defaultTimezone,
          ownerName: input.owner.name.trim(),
          ownerEmail,
          checkoutChannel,
          simulationOutcome,
          registrationTermsFingerprint: termsFingerprint,
        },
        ...(checkoutChannel === "BANK_TRANSFER"
          ? {
              acceptedContract: {
                registrationTermsText,
                registrationTermsFingerprint: termsFingerprint,
                initialObligationDueCalendarDays:
                  billingFinancialBankTransferConfig.getInitialObligationDueCalendarDays(),
              },
            }
          : {}),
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
          digestCandidates,
          input,
        );
        if (raced) {
          await transaction.commit();
          return raced;
        }

        if (
          checkoutChannel === "CHECKOUT_SIMULATION" &&
          (simulationOutcome === "REJECTED" || simulationOutcome === "CANCELLED")
        ) {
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
              simulationOutcome,
              offerValidatedAt: validatedOffer.validatedAt,
              status: simulationOutcome === "CANCELLED" ? "CANCELLED" : "REJECTED",
              registrationFlow,
            },
            transaction,
          );
          await transaction.commit();
          return {
            requestId: created.id,
            status: simulationOutcome === "CANCELLED" ? "CANCELLED" : "REJECTED",
            message: simulationStatusMessage(simulationOutcome, companyName),
          };
        }

        const { created, provisioned, initialObligationDueAt } = await activatePaidRegistration({
          transaction,
          companyName,
          defaultTimezone: input.company.defaultTimezone,
          ownerName: input.owner.name.trim(),
          ownerEmail,
          ownerPassword: input.owner.password,
          validatedOffer,
          snapshot,
          idempotencyKey,
          requestDigest,
          registrationFlow,
          simulationOutcome: checkoutChannel === "CHECKOUT_SIMULATION" ? "APPROVED" : null,
          generateInitialFinancialObligation: registrationFlow === "CHECKOUT_BANK_TRANSFER",
        });

        await transaction.commit();

        companyLocationZoneDefaultsService.scheduleGeocodingBackfillForCompany(provisioned.company.id);
        const emailResult = await userInvitationService.deliverEmail(
          provisioned.invitation.id,
          provisioned.rawToken,
        );

        return {
          requestId: created.id,
          status: "ACTIVATED",
          message:
            checkoutChannel === "BANK_TRANSFER"
              ? bankTransferActivatedMessage(companyName)
              : simulationStatusMessage("APPROVED", companyName),
          companyId: provisioned.company.id,
          ownerInvitationId: provisioned.invitation.id,
          ownerEmailMasked: maskEmail(ownerEmail),
          pendingSteps: activatedPendingSteps,
          emailVerificationSent: emailResult.sent,
          initialObligationDueAt: initialObligationDueAt?.toISOString(),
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
            digestCandidates,
            input,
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