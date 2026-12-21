import sql from "mssql";
import { BILLING_SUBSCRIPTION_OPEN_STATUSES } from "../../constants/billing-subscription";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import { companyRepository } from "../../repositories/companies/company.repository";
import type {
  BillingFinancialObligation,
  GenerateBillingFinancialObligationInput,
  GenerateBillingFinancialObligationResult,
  ListBillingFinancialObligationsInput,
} from "../../types/billing-financial-obligation";
import {
  obligationMatchesFingerprint,
  obligationMatchesReplayIdentity,
  resolveRequestedSettlementCurrencyForReplay,
  settlementCurrencyMatchesReplayRequest,
  type FinancialObligationGenerationFingerprint,
  type FinancialObligationReplayIdentity,
} from "../../utils/billing/billing-financial-obligation-idempotency";
import {
  assertContractBillingPeriodWindow,
  assertContractPeriodRange,
  assertContractPeriodWithinSubscription,
  assertContractPeriodWithinTerm,
  assertTermCoversInstant,
  doContractPeriodsOverlap,
  isRetroactiveFinancialObligationPeriod,
  parseContractInstant,
  resolveContractAnniversaryAnchorDay,
  startOfUtcDay,
} from "../../utils/billing/billing-financial-obligation-period";
import {
  assertCommercialEligibilityForFinancialObligation,
  isTermFinanciallyBillable,
  resolveFinancialObligationSnapshotFromTerm,
} from "../../utils/billing/billing-financial-obligation-snapshot";
import { resolveFinancialObligationSettlementInTransaction } from "../../utils/billing/billing-financial-obligation-settlement";
import { assertOrdinaryObligationAllowedForPromotion } from "../../utils/billing/billing-commercial-promotion-obligation-guard";
import { isDecimalString } from "../../utils/money-decimal";
import { acquireCompanyBillingAndPromotionLocks } from "../../utils/billing/billing-commercial-mutation-locks";
import { getDuplicateKeyConstraint, isDuplicateKeyError } from "../../utils/sql-server-errors";
import { resolveRecurringRecoveryAuthorizedFrom } from "../../utils/billing/billing-financial-recurring-recovery-config";
import { resolveContractAnniversaryInstant } from "../../utils/billing/billing-financial-recurring-obligation-schedule";
import { billingPolicyService } from "./billing-policy.service";

const OPEN_STATUSES = new Set<string>(BILLING_SUBSCRIPTION_OPEN_STATUSES);

const assertUuid = (value: string, field: string): void => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError(400, "BILLING_FINANCIAL_INVALID_ID", `${field} inválido.`);
  }
};

const mapDuplicateObligation = (error: unknown): AppError | null => {
  if (!isDuplicateKeyError(error)) {
    return null;
  }
  const constraint = getDuplicateKeyConstraint(error)?.toUpperCase() ?? "";
  if (constraint.includes("UX_BFO_COMPANY_SUBSCRIPTION_CONTRACT_PERIOD")) {
    return new AppError(
      409,
      "BILLING_FINANCIAL_OBLIGATION_PERIOD_EXISTS",
      "Ya existe una obligación para el mismo período contractual.",
    );
  }
  return new AppError(
    409,
    "BILLING_FINANCIAL_OBLIGATION_CONFLICT",
    "Conflicto al registrar la obligación financiera.",
  );
};

const findSubscriptionTermOrThrow = async (
  transaction: sql.Transaction,
  billingSubscriptionId: string,
  billingSubscriptionTermId: string,
) => {
  const term = await billingSubscriptionTermRepository.findByIdForSubscriptionInTransaction(
    transaction,
    billingSubscriptionId,
    billingSubscriptionTermId,
  );
  if (!term) {
    throw new AppError(
      404,
      "BILLING_SUBSCRIPTION_TERM_NOT_FOUND",
      "Condición contractual no encontrada para la suscripción.",
    );
  }
  return term;
};

const assertNoOverlappingObligations = (
  existing: BillingFinancialObligation[],
  candidateStart: Date,
  candidateEnd: Date,
  excludeObligationId?: string,
): void => {
  for (const row of existing) {
    if (excludeObligationId && row.id === excludeObligationId) {
      continue;
    }
    if (
      doContractPeriodsOverlap({
        periodStart: candidateStart,
        periodEnd: candidateEnd,
        otherPeriodStart: new Date(row.contractPeriodStart),
        otherPeriodEnd: new Date(row.contractPeriodEnd),
      })
    ) {
      throw new AppError(
        409,
        "BILLING_FINANCIAL_OBLIGATION_PERIOD_OVERLAP",
        "El período contractual se superpone con otra obligación existente.",
      );
    }
  }
};

const buildReplayIdentity = (input: {
  companyId: string;
  billingSubscriptionId: string;
  billingSubscriptionTermId: string;
  contractPeriodStart: Date;
  contractPeriodEnd: Date;
  dueAt: Date;
}): FinancialObligationReplayIdentity => ({
  companyId: input.companyId,
  billingSubscriptionId: input.billingSubscriptionId,
  billingSubscriptionTermId: input.billingSubscriptionTermId,
  contractPeriodStart: input.contractPeriodStart,
  contractPeriodEnd: input.contractPeriodEnd,
  dueAt: input.dueAt,
});

const buildFingerprint = (input: {
  companyId: string;
  billingSubscriptionId: string;
  billingSubscriptionTermId: string;
  contractPeriodStart: Date;
  contractPeriodEnd: Date;
  dueAt: Date;
  snapshotAgreedAmount: string;
  snapshotCurrency: string;
  settlementAgreedAmount: string;
  settlementCurrency: string;
  fxQuoteId: string | null;
}): FinancialObligationGenerationFingerprint => ({
  ...buildReplayIdentity(input),
  snapshotAgreedAmount: input.snapshotAgreedAmount,
  snapshotCurrency: input.snapshotCurrency,
  settlementAgreedAmount: input.settlementAgreedAmount,
  settlementCurrency: input.settlementCurrency,
  fxQuoteId: input.fxQuoteId,
});

const returnIdempotentReplay = async (
  obligation: BillingFinancialObligation,
  ownsTransaction: boolean,
  transaction: sql.Transaction,
): Promise<GenerateBillingFinancialObligationResult> => {
  if (ownsTransaction) {
    await transaction.commit();
  }
  return { obligation, idempotentReplay: true };
};

export const billingFinancialObligationService = {
  async generateFinancialObligation(
    input: GenerateBillingFinancialObligationInput,
  ): Promise<GenerateBillingFinancialObligationResult> {
    assertUuid(input.companyId, "companyId");
    assertUuid(input.billingSubscriptionId, "billingSubscriptionId");
    assertUuid(input.billingSubscriptionTermId, "billingSubscriptionTermId");

    const periodStart = parseContractInstant(input.contractPeriodStart);
    const periodEnd = parseContractInstant(input.contractPeriodEnd);
    const dueAt = parseContractInstant(input.dueAt);
    const referenceNow = input.referenceNow
      ? parseContractInstant(input.referenceNow)
      : new Date();

    assertContractPeriodRange(periodStart, periodEnd);

    const replayIdentity = buildReplayIdentity({
      companyId: input.companyId,
      billingSubscriptionId: input.billingSubscriptionId,
      billingSubscriptionTermId: input.billingSubscriptionTermId,
      contractPeriodStart: periodStart,
      contractPeriodEnd: periodEnd,
      dueAt,
    });

    const ownsTransaction = !input.enlistedTransaction;
    const pool = getPool();
    const transaction = input.enlistedTransaction ?? new sql.Transaction(pool);
    if (ownsTransaction) {
      await transaction.begin();
    }

    try {
      await acquireCompanyBillingAndPromotionLocks(transaction, {
        companyId: input.companyId,
        timeoutError: new AppError(
          409,
          "BILLING_FINANCIAL_OBLIGATION_LOCK_TIMEOUT",
          "No se pudo registrar la obligación financiera. Reintentá.",
        ),
      });

      const subscription = await billingSubscriptionRepository.findByIdForUpdate(
        input.billingSubscriptionId,
        transaction,
      );
      if (
        !subscription ||
        subscription.companyId.toUpperCase() !== input.companyId.toUpperCase()
      ) {
        throw new AppError(404, "BILLING_SUBSCRIPTION_NOT_FOUND", "Suscripción no encontrada.");
      }

      const existingByPeriod =
        await billingFinancialObligationRepository.findByContractPeriodInTransaction(transaction, {
          companyId: input.companyId,
          billingSubscriptionId: input.billingSubscriptionId,
          contractPeriodStart: periodStart,
          contractPeriodEnd: periodEnd,
        });

      if (existingByPeriod) {
        if (!obligationMatchesReplayIdentity(existingByPeriod, replayIdentity)) {
          throw new AppError(
            409,
            "BILLING_FINANCIAL_OBLIGATION_INCOMPATIBLE_REPLAY",
            "Ya existe una obligación para el período con condiciones distintas.",
          );
        }
        const requestedSettlementCurrency = resolveRequestedSettlementCurrencyForReplay(
          input.settlementCurrency,
          existingByPeriod,
        );
        if (
          !settlementCurrencyMatchesReplayRequest(existingByPeriod, requestedSettlementCurrency)
        ) {
          throw new AppError(
            409,
            "BILLING_FINANCIAL_OBLIGATION_INCOMPATIBLE_REPLAY",
            "La moneda de liquidación solicitada no coincide con la obligación existente.",
          );
        }
        return returnIdempotentReplay(existingByPeriod, ownsTransaction, transaction);
      }

      const company = await companyRepository.findById(input.companyId, transaction);
      if (!company) {
        throw new AppError(404, "COMPANY_NOT_FOUND", "Empresa no encontrada.");
      }

      if (!OPEN_STATUSES.has(subscription.subscriptionStatus)) {
        throw new AppError(
          409,
          "BILLING_FINANCIAL_SUBSCRIPTION_NOT_OPEN",
          "La suscripción no está abierta para generar obligaciones.",
        );
      }

      const term = await findSubscriptionTermOrThrow(
        transaction,
        input.billingSubscriptionId,
        input.billingSubscriptionTermId,
      );

      const subscriptionTerms = await billingSubscriptionTermRepository.listBySubscriptionId(
        input.billingSubscriptionId,
        transaction,
      );
      const anniversaryInstant = resolveContractAnniversaryInstant(
        subscriptionTerms,
        subscription,
      );
      if (!anniversaryInstant) {
        throw new AppError(
          409,
          "BILLING_FINANCIAL_ANNIVERSARY_UNRESOLVED",
          "No se pudo determinar el aniversario contractual.",
        );
      }
      const derivedAnchorDay = resolveContractAnniversaryAnchorDay(anniversaryInstant);
      if (
        input.contractAnniversaryAnchorDay != null &&
        input.contractAnniversaryAnchorDay !== derivedAnchorDay
      ) {
        throw new AppError(
          403,
          "BILLING_FINANCIAL_ANNIVERSARY_OVERRIDE_DENIED",
          "El aniversario contractual no puede sobrescribirse desde el llamador.",
        );
      }

      const envRecovery =
        input.generationChannel === "RECURRING_AUTOMATIC"
          ? resolveRecurringRecoveryAuthorizedFrom()
          : undefined;
      if (
        input.recurringRecoveryAuthorizedFrom != null &&
        input.generationChannel !== "RECURRING_AUTOMATIC"
      ) {
        throw new AppError(
          403,
          "BILLING_FINANCIAL_RECOVERY_NOT_ALLOWED",
          "La recuperación retroactiva solo aplica al worker recurrente interno.",
        );
      }
      if (input.generationChannel === "RECURRING_AUTOMATIC") {
        const callerRecoveryMs = input.recurringRecoveryAuthorizedFrom
          ? startOfUtcDay(parseContractInstant(input.recurringRecoveryAuthorizedFrom)).getTime()
          : null;
        const envRecoveryMs = envRecovery ? envRecovery.getTime() : null;
        if (callerRecoveryMs !== envRecoveryMs) {
          throw new AppError(
            403,
            "BILLING_FINANCIAL_RECOVERY_OVERRIDE_DENIED",
            "El corte de recuperación no coincide con la configuración autorizada.",
          );
        }
      }

      const obligationsForSubscription =
        await billingFinancialObligationRepository.listBySubscriptionForUpdate(
          transaction,
          input.companyId,
          input.billingSubscriptionId,
        );

      if (
        isRetroactiveFinancialObligationPeriod({
          periodStart,
          referenceNow,
        })
      ) {
        const recoveryFrom = envRecovery ? startOfUtcDay(envRecovery) : null;
        if (!recoveryFrom || periodStart.getTime() < recoveryFrom.getTime()) {
          throw new AppError(
            400,
            "BILLING_FINANCIAL_RETROACTIVE_PERIOD",
            "No se genera deuda retroactiva sin autorización explícita.",
          );
        }
      }

      if (term.cancelledAt != null) {
        throw new AppError(
          409,
          "BILLING_FINANCIAL_TERM_CANCELLED",
          "La condición contractual está cancelada.",
        );
      }

      const promotionSettlementHint = await assertOrdinaryObligationAllowedForPromotion({
        companyId: input.companyId,
        billingSubscriptionId: input.billingSubscriptionId,
        contractPeriodStart: periodStart,
        contractPeriodEnd: periodEnd,
        termAgreedAmount: term.agreedAmount,
        termCurrency: term.currency,
        termBillingPeriod: term.billingPeriod,
        settlementCurrency: input.settlementCurrency,
        transaction,
      });

      assertContractBillingPeriodWindow(
        term.billingPeriod,
        periodStart,
        periodEnd,
        derivedAnchorDay,
      );

      if (!isTermFinanciallyBillable(term)) {
        if (term.contractKind == null) {
          throw new AppError(
            409,
            "BILLING_FINANCIAL_LEGACY_TERM",
            "El contrato no tiene configuración financiera suficiente.",
          );
        }
        throw new AppError(
          409,
          "BILLING_FINANCIAL_TRIAL_NOT_BILLABLE",
          "No se generan obligaciones durante un período de prueba.",
        );
      }

      assertTermCoversInstant(
        new Date(term.effectiveFrom),
        term.effectiveTo ? new Date(term.effectiveTo) : null,
        periodStart,
      );

      assertContractPeriodWithinTerm({
        periodStart,
        periodEnd,
        termEffectiveFrom: new Date(term.effectiveFrom),
        termEffectiveTo: term.effectiveTo ? new Date(term.effectiveTo) : null,
      });
      assertContractPeriodWithinSubscription({
        periodStart,
        periodEnd,
        subscriptionEffectiveFrom: new Date(subscription.effectiveFrom),
        subscriptionEffectiveTo: subscription.effectiveTo ? new Date(subscription.effectiveTo) : null,
      });

      const policy = await billingPolicyService.getCompanyBillingPolicyInTransaction(
        transaction,
        input.companyId,
        periodStart,
      );

      let commercialSnapshot: ReturnType<typeof resolveFinancialObligationSnapshotFromTerm>;
      try {
        commercialSnapshot = resolveFinancialObligationSnapshotFromTerm(term);
      } catch {
        throw new AppError(
          409,
          "BILLING_FINANCIAL_INVALID_SNAPSHOT_AMOUNT",
          "El importe contractual no es válido.",
        );
      }

      if (!isDecimalString(commercialSnapshot.snapshotAgreedAmount)) {
        throw new AppError(
          409,
          "BILLING_FINANCIAL_INVALID_SNAPSHOT_AMOUNT",
          "El importe contractual no es válido.",
        );
      }

      try {
        assertCommercialEligibilityForFinancialObligation({
          policy,
          term,
          snapshotAgreedAmount: commercialSnapshot.snapshotAgreedAmount,
        });
      } catch {
        if (policy.isExempt || !policy.requiresPayment) {
          throw new AppError(
            409,
            "BILLING_FINANCIAL_NOT_PAYMENT_ELIGIBLE",
            "La empresa no está habilitada para generar obligaciones de pago.",
          );
        }
        throw new AppError(
          409,
          "BILLING_FINANCIAL_NOT_BILLABLE",
          "No se puede generar la obligación financiera con las condiciones actuales.",
        );
      }

      const fxQuoteReferenceAt = input.fxQuoteReferenceAt ?? periodStart;
      const resolvedSettlementCurrency =
        input.settlementCurrency ??
        promotionSettlementHint?.settlementCurrency ??
        commercialSnapshot.snapshotCurrency;
      let settlementSnapshot: Awaited<
        ReturnType<typeof resolveFinancialObligationSettlementInTransaction>
      >;
      try {
        settlementSnapshot = await resolveFinancialObligationSettlementInTransaction(transaction, {
          contractAmount: commercialSnapshot.snapshotAgreedAmount,
          contractCurrency: commercialSnapshot.snapshotCurrency,
          settlementCurrency: resolvedSettlementCurrency,
          fxQuoteReferenceAt,
        });
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        throw new AppError(
          409,
          "BILLING_FX_SETTLEMENT_FAILED",
          "No se pudo resolver la liquidación de la obligación.",
        );
      }

      const fingerprint = buildFingerprint({
        companyId: input.companyId,
        billingSubscriptionId: input.billingSubscriptionId,
        billingSubscriptionTermId: input.billingSubscriptionTermId,
        contractPeriodStart: periodStart,
        contractPeriodEnd: periodEnd,
        dueAt,
        snapshotAgreedAmount: commercialSnapshot.snapshotAgreedAmount,
        snapshotCurrency: commercialSnapshot.snapshotCurrency,
        settlementAgreedAmount: settlementSnapshot.settlementAgreedAmount,
        settlementCurrency: settlementSnapshot.settlementCurrency,
        fxQuoteId: settlementSnapshot.fxQuoteId,
      });

      assertNoOverlappingObligations(obligationsForSubscription, periodStart, periodEnd);

      try {
        const inserted = await billingFinancialObligationRepository.insertInTransaction(
          transaction,
          {
            companyId: input.companyId,
            billingSubscriptionId: input.billingSubscriptionId,
            billingSubscriptionTermId: input.billingSubscriptionTermId,
            contractPeriodStart: periodStart,
            contractPeriodEnd: periodEnd,
            snapshotAgreedAmount: commercialSnapshot.snapshotAgreedAmount,
            snapshotCurrency: commercialSnapshot.snapshotCurrency,
            settlementAgreedAmount: settlementSnapshot.settlementAgreedAmount,
            settlementCurrency: settlementSnapshot.settlementCurrency,
            fxQuoteId: settlementSnapshot.fxQuoteId,
            fxQuoteRate: settlementSnapshot.fxQuoteRate,
            fxQuoteSource: settlementSnapshot.fxQuoteSource,
            fxQuoteEffectiveAt: settlementSnapshot.fxQuoteEffectiveAt
              ? new Date(settlementSnapshot.fxQuoteEffectiveAt)
              : null,
            fxRoundingPolicy: settlementSnapshot.fxRoundingPolicy,
            dueAt,
            createdByUserId: input.createdByUserId ?? null,
          },
        );

        if (ownsTransaction) {
          await transaction.commit();
        }
        return { obligation: inserted, idempotentReplay: false };
      } catch (error) {
        const mapped = mapDuplicateObligation(error);
        if (mapped?.code === "BILLING_FINANCIAL_OBLIGATION_PERIOD_EXISTS") {
          const raced =
            await billingFinancialObligationRepository.findByContractPeriodInTransaction(
              transaction,
              {
                companyId: input.companyId,
                billingSubscriptionId: input.billingSubscriptionId,
                contractPeriodStart: periodStart,
                contractPeriodEnd: periodEnd,
              },
            );
          if (raced && obligationMatchesFingerprint(raced, fingerprint)) {
            return returnIdempotentReplay(raced, ownsTransaction, transaction);
          }
          if (raced && obligationMatchesReplayIdentity(raced, replayIdentity)) {
            const requestedSettlementCurrency = resolveRequestedSettlementCurrencyForReplay(
              input.settlementCurrency,
              raced,
            );
            if (!settlementCurrencyMatchesReplayRequest(raced, requestedSettlementCurrency)) {
              throw new AppError(
                409,
                "BILLING_FINANCIAL_OBLIGATION_INCOMPATIBLE_REPLAY",
                "La moneda de liquidación solicitada no coincide con la obligación existente.",
              );
            }
            return returnIdempotentReplay(raced, ownsTransaction, transaction);
          }
          throw new AppError(
            409,
            "BILLING_FINANCIAL_OBLIGATION_INCOMPATIBLE_REPLAY",
            "Ya existe una obligación para el período con condiciones distintas.",
          );
        }
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    } catch (error) {
      if (ownsTransaction) {
        try {
          await transaction.rollback();
        } catch {
          // transaction may already be aborted
        }
      }
      throw error;
    }
  },

  async getFinancialObligationById(
    companyId: string,
    obligationId: string,
  ): Promise<BillingFinancialObligation> {
    assertUuid(companyId, "companyId");
    assertUuid(obligationId, "obligationId");
    const obligation = await billingFinancialObligationRepository.findByIdForCompany(
      companyId,
      obligationId,
    );
    if (!obligation) {
      throw new AppError(404, "BILLING_FINANCIAL_OBLIGATION_NOT_FOUND", "Obligación no encontrada.");
    }
    return obligation;
  },

  async listFinancialObligations(input: ListBillingFinancialObligationsInput): Promise<{
    obligations: BillingFinancialObligation[];
    total: number;
  }> {
    assertUuid(input.companyId, "companyId");
    if (input.billingSubscriptionId) {
      assertUuid(input.billingSubscriptionId, "billingSubscriptionId");
    }
    return billingFinancialObligationRepository.listByCompany({
      companyId: input.companyId,
      billingSubscriptionId: input.billingSubscriptionId,
      dueAtFrom: input.dueAtFrom ? parseContractInstant(input.dueAtFrom) : undefined,
      dueAtTo: input.dueAtTo ? parseContractInstant(input.dueAtTo) : undefined,
      limit: input.limit,
      offset: input.offset,
    });
  },
};