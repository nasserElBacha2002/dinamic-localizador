import sql from "mssql";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import { billingFinancialNotificationMetrics } from "../../utils/billing/billing-financial-notification-metrics";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import { computeNextRecurringPeriodCandidates } from "../../utils/billing/billing-financial-recurring-obligation-schedule";
import { resolveRecurringRecoveryAuthorizedFrom } from "../../utils/billing/billing-financial-recurring-recovery-config";
import { billingFinancialNotificationService } from "./billing-financial-notification.service";
import { billingFinancialObligationService } from "./billing-financial-obligation.service";

const resolveTermAtInstant = (
  terms: BillingSubscriptionTerm[],
  at: Date,
): BillingSubscriptionTerm | null => {
  const atMs = at.getTime();
  const matches = terms
    .filter((term) => term.cancelledAt == null)
    .filter((term) => {
      const fromMs = parseContractInstant(term.effectiveFrom).getTime();
      const toMs = term.effectiveTo
        ? parseContractInstant(term.effectiveTo).getTime()
        : Number.POSITIVE_INFINITY;
      return fromMs <= atMs && atMs < toMs;
    })
    .sort(
      (left, right) =>
        parseContractInstant(right.effectiveFrom).getTime() -
        parseContractInstant(left.effectiveFrom).getTime(),
    );
  return matches[0] ?? null;
};

export const billingFinancialRecurringObligationRuntime = {
  isDryRun: () => env.BILLING_FINANCIAL_RECURRING_OBLIGATION_DRY_RUN,
  batchSize: () => env.BILLING_FINANCIAL_RECURRING_OBLIGATION_BATCH_SIZE,
  maxPeriodsPerRun: () => env.BILLING_FINANCIAL_RECURRING_OBLIGATION_MAX_PERIODS_PER_RUN,
  recoveryAuthorizedFrom: resolveRecurringRecoveryAuthorizedFrom,
};

export const billingFinancialRecurringObligationService = {
  async processDueRenewals(referenceNow: Date = new Date()): Promise<Record<string, number>> {
    const counts = {
      generated: 0,
      skipped: 0,
      dryRun: 0,
      idempotentReplay: 0,
      errors: 0,
    };
    const batchSize = billingFinancialRecurringObligationRuntime.batchSize();
    let afterId: string | null = null;
    let recoveryAuthorizedFrom: Date | undefined;
    try {
      recoveryAuthorizedFrom = billingFinancialRecurringObligationRuntime.recoveryAuthorizedFrom();
    } catch (error) {
      counts.errors += 1;
      billingFinancialNotificationMetrics.recurringRunCompleted(counts);
      throw error;
    }

    const RECURRING_SKIP_ERROR_CODES = new Set([
      "BILLING_FINANCIAL_RETROACTIVE_PERIOD",
      "BILLING_FINANCIAL_TRIAL_NOT_BILLABLE",
      "BILLING_FINANCIAL_LEGACY_TERM",
      "BILLING_FINANCIAL_TERM_CANCELLED",
      "BILLING_FINANCIAL_OBLIGATION_PERIOD_EXISTS",
      "BILLING_FINANCIAL_OBLIGATION_INCOMPATIBLE_REPLAY",
      "BILLING_FINANCIAL_NOT_PAYMENT_ELIGIBLE",
      "BILLING_FINANCIAL_NOT_BILLABLE",
      "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
      "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
      "BILLING_FX_QUOTE_NOT_FOUND",
      "BILLING_FX_SOURCE_NOT_ALLOWED",
      "BILLING_FINANCIAL_PROMOTION_CONTRACT_MISMATCH",
      "BILLING_FINANCIAL_PROMOTION_SETTLEMENT_MISMATCH",
      "BILLING_FINANCIAL_PROMOTION_SETTLEMENT_ARS_REQUIRED",
    ]);

    for (;;) {
      const subscriptions = await billingSubscriptionRepository.listActiveSubscriptionsForRecurringBatch(
        {
          limit: batchSize,
          afterSubscriptionId: afterId,
        },
      );
      if (subscriptions.length === 0) {
        break;
      }
      afterId = subscriptions[subscriptions.length - 1].id;

      for (const subscription of subscriptions) {
        try {
          const terms = await billingSubscriptionTermRepository.listBySubscriptionId(subscription.id);
          const latestEnd =
            await billingFinancialObligationRepository.findLatestContractPeriodEndForSubscription(
              subscription.companyId,
              subscription.id,
            );
          const candidates = computeNextRecurringPeriodCandidates({
            subscription,
            terms,
            latestObligationPeriodEnd: latestEnd,
            hasAnyObligation: latestEnd != null,
            resolveTermAt: (at) => resolveTermAtInstant(terms, at),
            referenceNow,
            recoveryAuthorizedFrom,
            maxCandidates: billingFinancialRecurringObligationRuntime.maxPeriodsPerRun(),
          });

          if (candidates.length === 0) {
            counts.skipped += 1;
            continue;
          }

          for (const candidate of candidates) {
            if (billingFinancialRecurringObligationRuntime.isDryRun()) {
              counts.dryRun += 1;
              billingFinancialNotificationMetrics.obligationDryRun({
                companyId: subscription.companyId,
                subscriptionId: subscription.id,
              });
              continue;
            }

            const pool = getPool();
            const transaction = new sql.Transaction(pool);
            await transaction.begin();
            try {
              const generated = await billingFinancialObligationService.generateFinancialObligation({
                companyId: subscription.companyId,
                billingSubscriptionId: subscription.id,
                billingSubscriptionTermId: candidate.billingSubscriptionTermId,
                contractPeriodStart: candidate.contractPeriodStart,
                contractPeriodEnd: candidate.contractPeriodEnd,
                dueAt: candidate.dueAt,
                referenceNow,
                generationChannel: "RECURRING_AUTOMATIC",
                recurringRecoveryAuthorizedFrom: recoveryAuthorizedFrom,
                enlistedTransaction: transaction,
              });

              if (!generated.idempotentReplay) {
                await billingFinancialNotificationService.enqueueObligationLifecycleInTransaction(
                  transaction,
                  {
                    obligation: generated.obligation,
                    includeNewObligation: true,
                    referenceNow,
                  },
                );
              } else {
                counts.idempotentReplay += 1;
              }
              await transaction.commit();
              if (!generated.idempotentReplay) {
                counts.generated += 1;
                billingFinancialNotificationMetrics.obligationGenerated({
                  companyId: subscription.companyId,
                  obligationId: generated.obligation.id,
                  idempotentReplay: false,
                });
              }
            } catch (error) {
              try {
                await transaction.rollback();
              } catch {
                /* ignore */
              }
              if (error instanceof AppError && RECURRING_SKIP_ERROR_CODES.has(error.code)) {
                counts.skipped += 1;
                billingFinancialNotificationMetrics.obligationSkipped({
                  companyId: subscription.companyId,
                  subscriptionId: subscription.id,
                  reason: error.code,
                });
                continue;
              }
              throw error;
            }
          }
        } catch (error) {
          if (error instanceof AppError && RECURRING_SKIP_ERROR_CODES.has(error.code)) {
            counts.skipped += 1;
          } else {
            counts.errors += 1;
          }
        }
      }

      if (subscriptions.length < batchSize) {
        break;
      }
    }

    billingFinancialNotificationMetrics.recurringRunCompleted(counts);
    return counts;
  },
};