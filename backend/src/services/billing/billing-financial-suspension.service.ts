import sql from "mssql";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import {
  BILLING_FINANCIAL_SUSPENSION_DELINQUENCY_WORKER_NAME,
} from "../../constants/billing-financial-suspension";
import { billingFinancialSuspensionRepository } from "../../repositories/billing/billing-financial-suspension.repository";
import type { CompanyFinancialSuspensionHistory } from "../../types/billing-financial-suspension";
import type {
  FinancialSuspensionDetailedView,
  FinancialSuspensionPublicView,
} from "../../types/billing-financial-suspension";
import {
  evaluateCompanyMorosity,
  type MorosityObligationSnapshot,
} from "../../utils/billing/billing-financial-morosity-policy";
import { lockCompanyFinancialScopesInOrder } from "../../utils/billing/billing-financial-scope";
import { billingFinancialSuspensionMetrics } from "../../utils/billing/billing-financial-suspension-metrics";
import {
  isBillingFinancialSuspensionDryRun,
  isBillingFinancialSuspensionEnforcementEnabled,
  shouldExposeEffectiveFinancialSuspension,
  shouldPersistFinancialSuspensionChanges,
} from "../../utils/billing/billing-financial-suspension-enforcement";
import { addFinancialAggregateDecimal } from "../../utils/billing/billing-financial-aggregate-arithmetic";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import { billingCommercialModalityService } from "./billing-commercial-modality.service";
import { billingFinancialNotificationService } from "./billing-financial-notification.service";
import { billingPolicyService } from "./billing-policy.service";
import { systemLogger } from "../../utils/system-logs/logger";

const movementLockTimeout = (message: string) =>
  new AppError(409, "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT", message);

export type SuspensionReevaluationOutcome =
  | "skipped_worker_disabled"
  | "skipped_enforcement"
  | "policy_exempt"
  | "evaluation_error"
  | "unchanged"
  | "open_maintained"
  | "applied"
  | "resolved"
  | "proximity_notified"
  | "dry_run_would_apply"
  | "dry_run_would_resolve"
  | "dry_run_would_proximity"
  | "dry_run_open_maintained";

export const billingFinancialSuspensionRuntime = {
  isDryRun: () => isBillingFinancialSuspensionDryRun(),
  workerEnabled: () => env.BILLING_FINANCIAL_SUSPENSION_WORKER_ENABLED,
  batchSize: () => env.BILLING_FINANCIAL_SUSPENSION_BATCH_SIZE,
  graceDays: () => env.BILLING_FINANCIAL_SUSPENSION_GRACE_DAYS,
  proximityLeadDays: () => env.BILLING_FINANCIAL_SUSPENSION_PROXIMITY_LEAD_DAYS,
};

const groupCausalByCurrency = (
  eligible: Array<{ currency: string; pendingBalance: string }>,
): FinancialSuspensionDetailedView["causalDebtByCurrency"] => {
  const map = new Map<string, { currency: string; pendingBalance: string; obligationCount: number }>();
  for (const row of eligible) {
    const entry = map.get(row.currency) ?? {
      currency: row.currency,
      pendingBalance: "0",
      obligationCount: 0,
    };
    entry.obligationCount += 1;
    entry.pendingBalance = addFinancialAggregateDecimal(entry.pendingBalance, row.pendingBalance);
    map.set(row.currency, entry);
  }
  return [...map.values()].sort((a, b) => a.currency.localeCompare(b.currency));
};

export const billingFinancialSuspensionService = {
  async listCompanySuspensionHistory(companyId: string): Promise<CompanyFinancialSuspensionHistory> {
    const history = await billingFinancialSuspensionRepository.listHistoryByCompany(companyId);
    const active =
      history.find((row) => row.resolvedAt == null && row.suspensionCause === "AUTOMATIC_DELINQUENCY") ??
      null;
    return { active, history };
  },

  buildPublicView(
    active: CompanyFinancialSuspensionHistory["active"],
    options?: { enforcementEffective?: boolean },
  ): FinancialSuspensionPublicView {
    const enforcementEffective = options?.enforcementEffective ?? shouldExposeEffectiveFinancialSuspension();
    return {
      active: enforcementEffective && active != null,
      startedAt: enforcementEffective && active != null ? active.startedAt : null,
    };
  },

  buildHistoricalEpisodeView(
    episode: CompanyFinancialSuspensionHistory["active"],
  ): FinancialSuspensionDetailedView["historicalEpisodeObligations"] {
    if (!episode) {
      return [];
    }
    return episode.obligations.map((row) => ({
      obligationId: row.obligationId,
      pendingBalance: row.snapshotPendingBalance,
      currency: row.snapshotCurrency,
      dueAt: row.snapshotDueAt,
      episodeStartedAt: episode.startedAt,
      episodeResolvedAt: episode.resolvedAt,
    }));
  },

  async buildLiveCausalDetailedView(
    companyId: string,
    active: CompanyFinancialSuspensionHistory["active"],
  ): Promise<FinancialSuspensionDetailedView | null> {
    if (!shouldExposeEffectiveFinancialSuspension() || active == null) {
      return null;
    }
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    const publicView = this.buildPublicView(active, { enforcementEffective: true });
    if (policy.isExempt || !policy.requiresPayment) {
      return {
        ...publicView,
        operationalAccessRestricted: policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED",
        otherRestrictionsRemain:
          policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY" ||
          policy.commercialModality === "TRIAL_EXPIRED_READ_ONLY",
        causalDebtByCurrency: [],
        causalObligations: [],
        historicalEpisodeObligations: [],
      };
    }

    const referenceNow = new Date();
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    let eligible: ReturnType<typeof evaluateCompanyMorosity>["eligible"] = [];
    try {
      const scopes = await lockCompanyFinancialScopesInOrder(
        transaction,
        companyId,
        movementLockTimeout("No se pudo evaluar la deuda causal."),
      );
      const morosity = evaluateCompanyMorosity({
        scopes: [...scopes.values()],
        referenceNow,
        graceDays: billingFinancialSuspensionRuntime.graceDays(),
        proximityLeadDays: billingFinancialSuspensionRuntime.proximityLeadDays(),
      });
      eligible = morosity.hasEvaluationError ? [] : morosity.eligible;
      await transaction.rollback();
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // preserve root
      }
      throw error;
    }

    const causalObligations = eligible.map((row) => ({
      obligationId: row.obligationId,
      pendingBalance: row.pendingBalance,
      currency: row.currency,
      dueAt: row.dueAt,
    }));

    return {
      ...publicView,
      operationalAccessRestricted: policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED",
      otherRestrictionsRemain:
        policy.commercialModality === "TRIAL_EXPIRED_READ_ONLY" &&
        policy.operationalRestriction !== "FINANCIAL_PAYMENT_SUSPENDED",
      causalDebtByCurrency: groupCausalByCurrency(eligible),
      causalObligations,
      historicalEpisodeObligations: [],
    };
  },

  async planCompanyReevaluation(input: {
    companyId: string;
    referenceNow: Date;
    transaction?: sql.Transaction;
  }): Promise<{
    outcome: SuspensionReevaluationOutcome;
    morosityEligible: MorosityObligationSnapshot[];
    morosityProximity: MorosityObligationSnapshot[];
    hasEvaluationError: boolean;
    hasOpen: boolean;
    openSuspensionId: string | null;
    shouldCloseObsoleteOpenEpisode: boolean;
  }> {
    const dryRunPlan = isBillingFinancialSuspensionDryRun() || !isBillingFinancialSuspensionEnforcementEnabled();

    const policy = input.transaction
      ? await billingCommercialModalityService.resolveCompanyBillingPolicyInTransaction(
          input.transaction,
          input.companyId,
          input.referenceNow,
        )
      : await billingCommercialModalityService.resolveCompanyBillingPolicy(
          input.companyId,
          input.referenceNow,
        );

    const acquireScopes = async (transaction: sql.Transaction) =>
      lockCompanyFinancialScopesInOrder(
        transaction,
        input.companyId,
        movementLockTimeout("No se pudo evaluar la suspensión financiera. Reintentá."),
      );

    const runMorosity = async (transaction: sql.Transaction) => {
      const scopes = await acquireScopes(transaction);
      return evaluateCompanyMorosity({
        scopes: [...scopes.values()],
        referenceNow: input.referenceNow,
        graceDays: billingFinancialSuspensionRuntime.graceDays(),
        proximityLeadDays: billingFinancialSuspensionRuntime.proximityLeadDays(),
      });
    };

    const morosity = input.transaction
      ? await runMorosity(input.transaction)
      : await (async () => {
          const pool = getPool();
          const transaction = new sql.Transaction(pool);
          await transaction.begin();
          try {
            const result = await runMorosity(transaction);
            await transaction.rollback();
            return result;
          } catch (error) {
            try {
              await transaction.rollback();
            } catch {
              // preserve root
            }
            throw error;
          }
        })();

    const open = input.transaction
      ? await billingFinancialSuspensionRepository.findOpenAutomaticByCompanyInTransaction(
          input.transaction,
          input.companyId,
        )
      : await billingFinancialSuspensionRepository.findOpenAutomaticByCompany(input.companyId);

    if (morosity.hasEvaluationError) {
      return {
        outcome: "evaluation_error",
        morosityEligible: [],
        morosityProximity: [],
        hasEvaluationError: true,
        hasOpen: open != null,
        openSuspensionId: open?.id ?? null,
        shouldCloseObsoleteOpenEpisode: false,
      };
    }

    if (policy.isExempt || !policy.requiresPayment) {
      const shouldCloseObsoleteOpenEpisode =
        open != null && morosity.eligible.length === 0;
      return {
        outcome: "policy_exempt",
        morosityEligible: morosity.eligible,
        morosityProximity: morosity.proximity,
        hasEvaluationError: false,
        hasOpen: open != null,
        openSuspensionId: open?.id ?? null,
        shouldCloseObsoleteOpenEpisode,
      };
    }

    if (morosity.eligible.length > 0) {
      if (open) {
        return {
          outcome: dryRunPlan ? "dry_run_open_maintained" : "open_maintained",
          morosityEligible: morosity.eligible,
          morosityProximity: morosity.proximity,
          hasEvaluationError: false,
          hasOpen: true,
          openSuspensionId: open.id,
          shouldCloseObsoleteOpenEpisode: false,
        };
      }
      return {
        outcome: dryRunPlan ? "dry_run_would_apply" : "applied",
        morosityEligible: morosity.eligible,
        morosityProximity: morosity.proximity,
        hasEvaluationError: false,
        hasOpen: false,
        openSuspensionId: null,
        shouldCloseObsoleteOpenEpisode: false,
      };
    }

    if (open) {
      return {
        outcome: dryRunPlan ? "dry_run_would_resolve" : "resolved",
        morosityEligible: [],
        morosityProximity: [],
        hasEvaluationError: false,
        hasOpen: true,
        openSuspensionId: open.id,
        shouldCloseObsoleteOpenEpisode: false,
      };
    }

    if (morosity.proximity.length > 0) {
      return {
        outcome: dryRunPlan ? "dry_run_would_proximity" : "proximity_notified",
        morosityEligible: [],
        morosityProximity: morosity.proximity,
        hasEvaluationError: false,
        hasOpen: false,
        openSuspensionId: null,
        shouldCloseObsoleteOpenEpisode: false,
      };
    }

    return {
      outcome: "unchanged",
      morosityEligible: [],
      morosityProximity: [],
      hasEvaluationError: false,
      hasOpen: false,
      openSuspensionId: null,
      shouldCloseObsoleteOpenEpisode: false,
    };
  },

  async resolveObsoleteOpenEpisodeInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      referenceNow: Date;
      enqueueNotifications: boolean;
    },
  ): Promise<SuspensionReevaluationOutcome> {
    const scopes = await lockCompanyFinancialScopesInOrder(
      transaction,
      input.companyId,
      movementLockTimeout("No se pudo evaluar la suspensión financiera. Reintentá."),
    );
    const morosity = evaluateCompanyMorosity({
      scopes: [...scopes.values()],
      referenceNow: input.referenceNow,
      graceDays: billingFinancialSuspensionRuntime.graceDays(),
      proximityLeadDays: billingFinancialSuspensionRuntime.proximityLeadDays(),
    });
    if (morosity.hasEvaluationError) {
      return "evaluation_error";
    }
    const open =
      await billingFinancialSuspensionRepository.findOpenAutomaticByCompanyInTransaction(
        transaction,
        input.companyId,
      );
    if (!open) {
      return "skipped_enforcement";
    }
    if (morosity.eligible.length > 0) {
      return "skipped_enforcement";
    }
    if (input.enqueueNotifications) {
      const withObligations =
        await billingFinancialSuspensionRepository.findOpenAutomaticWithObligationsInTransaction(
          transaction,
          input.companyId,
        );
      await billingFinancialNotificationService.enqueueSuspensionResolvedInTransaction(transaction, {
        companyId: input.companyId,
        billingFinancialSuspensionId: open.id,
        billingFinancialObligationId: withObligations?.obligations[0]?.obligationId ?? null,
        scheduledAt: input.referenceNow,
        eventPendingBalance: null,
      });
    }
    await billingFinancialSuspensionRepository.resolveInTransaction(transaction, {
      suspensionId: open.id,
      companyId: input.companyId,
      resolvedAt: input.referenceNow,
      resolutionCause: "AUTOMATIC_DEBT_CLEARED",
    });
    return "resolved";
  },

  async reevaluateCompanyInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      referenceNow?: Date;
      source?: "worker" | "payment";
    },
  ): Promise<SuspensionReevaluationOutcome> {
    const source = input.source ?? "payment";
    if (source === "worker" && !billingFinancialSuspensionRuntime.workerEnabled()) {
      return "skipped_worker_disabled";
    }
    const referenceNow = input.referenceNow ?? new Date();

    if (!isBillingFinancialSuspensionEnforcementEnabled()) {
      if (source === "payment") {
        return this.resolveObsoleteOpenEpisodeInTransaction(transaction, {
          companyId: input.companyId,
          referenceNow,
          enqueueNotifications: false,
        });
      }
      return "skipped_enforcement";
    }

    const plan = await this.planCompanyReevaluation({
      companyId: input.companyId,
      referenceNow,
      transaction,
    });

    if (plan.outcome === "policy_exempt") {
      if (
        plan.shouldCloseObsoleteOpenEpisode &&
        plan.openSuspensionId &&
        shouldPersistFinancialSuspensionChanges()
      ) {
        await billingFinancialSuspensionRepository.resolveInTransaction(transaction, {
          suspensionId: plan.openSuspensionId,
          companyId: input.companyId,
          resolvedAt: referenceNow,
          resolutionCause: "AUTOMATIC_DEBT_CLEARED",
        });
        return "resolved";
      }
      return "policy_exempt";
    }
    if (plan.hasEvaluationError) {
      systemLogger.warn({
        module: "billing",
        event: "billing.financial-suspension.evaluation-failed",
        message: "Financial suspension skipped due to obligation evaluation error",
        companyId: input.companyId,
      });
      return "evaluation_error";
    }

    if (!shouldPersistFinancialSuspensionChanges()) {
      return plan.outcome;
    }

    const obligationLinks = plan.morosityEligible.map((row) => ({
      obligationId: row.obligationId,
      snapshotPendingBalance: row.pendingBalance,
      snapshotCurrency: row.currency,
      snapshotDueAt: parseContractInstant(row.dueAt),
    }));

    if (plan.morosityEligible.length > 0) {
      if (plan.hasOpen && plan.openSuspensionId) {
        return "open_maintained";
      }

      const startedAt = referenceNow;
      const inserted = await billingFinancialSuspensionRepository.insertSuspensionInTransaction(
        transaction,
        {
          companyId: input.companyId,
          suspensionCause: "AUTOMATIC_DELINQUENCY",
          origin: "AUTOMATIC_SYSTEM",
          startedAt,
        },
      );
      await billingFinancialSuspensionRepository.insertInitialCausalObligationsInTransaction(
        transaction,
        {
          suspensionId: inserted.id,
          companyId: input.companyId,
          obligations: obligationLinks,
        },
      );
      const primary = plan.morosityEligible[0];
      await billingFinancialNotificationService.enqueueSuspensionAppliedInTransaction(transaction, {
        companyId: input.companyId,
        billingFinancialSuspensionId: inserted.id,
        billingFinancialObligationId: null,
        scheduledAt: startedAt,
        eventPendingBalance: null,
      });
      return "applied";
    }

    if (plan.hasOpen && plan.openSuspensionId) {
      const openSuspension =
        await billingFinancialSuspensionRepository.findOpenAutomaticWithObligationsInTransaction(
          transaction,
          input.companyId,
        );
      const primarySnapshot = openSuspension?.obligations[0];
      await billingFinancialNotificationService.enqueueSuspensionResolvedInTransaction(transaction, {
        companyId: input.companyId,
        billingFinancialSuspensionId: plan.openSuspensionId,
        billingFinancialObligationId: primarySnapshot?.obligationId ?? null,
        scheduledAt: referenceNow,
        eventPendingBalance: null,
      });
      await billingFinancialSuspensionRepository.resolveInTransaction(transaction, {
        suspensionId: plan.openSuspensionId,
        companyId: input.companyId,
        resolvedAt: referenceNow,
        resolutionCause: "AUTOMATIC_DEBT_CLEARED",
      });
      return "resolved";
    }

    if (plan.morosityProximity.length > 0) {
      const lead = plan.morosityProximity[0];
      await billingFinancialNotificationService.enqueueSuspensionProximityInTransaction(transaction, {
        companyId: input.companyId,
        billingFinancialObligationId: lead.obligationId,
        scheduledAt: referenceNow,
        eventPendingBalance: lead.pendingBalance,
      });
      return "proximity_notified";
    }

    return "unchanged";
  },

  async processBatch(referenceNow: Date = new Date()): Promise<Record<string, number>> {
    const counts = {
      evaluated: 0,
      applied: 0,
      resolved: 0,
      proximity: 0,
      skipped: 0,
      dryRun: 0,
      hypotheticalApplied: 0,
      hypotheticalResolved: 0,
      hypotheticalProximity: 0,
      errors: 0,
    };

    if (!billingFinancialSuspensionRuntime.workerEnabled()) {
      billingFinancialSuspensionMetrics.runCompleted(counts);
      return counts;
    }

    const persist = shouldPersistFinancialSuspensionChanges();
    const batchSize = billingFinancialSuspensionRuntime.batchSize();
    const evaluateCompany = async (companyId: string): Promise<void> => {
      counts.evaluated += 1;
      try {
        if (persist) {
          const pool = getPool();
          const transaction = new sql.Transaction(pool);
          await transaction.begin();
          let outcome: SuspensionReevaluationOutcome = "unchanged";
          try {
            outcome = await this.reevaluateCompanyInTransaction(transaction, {
              companyId,
              referenceNow,
              source: "worker",
            });
            await transaction.commit();
          } catch (error) {
            try {
              await transaction.rollback();
            } catch {
              // preserve root
            }
            throw error;
          }
          if (outcome === "applied") {
            counts.applied += 1;
            billingFinancialSuspensionMetrics.companyEvaluated({ companyId, outcome: "applied" });
          } else if (outcome === "resolved") {
            counts.resolved += 1;
            billingFinancialSuspensionMetrics.companyEvaluated({ companyId, outcome: "resolved" });
          } else if (outcome === "proximity_notified") {
            counts.proximity += 1;
          } else if (outcome === "evaluation_error") {
            counts.errors += 1;
          } else if (
            outcome === "policy_exempt" ||
            outcome === "open_maintained" ||
            outcome === "skipped_enforcement" ||
            outcome === "unchanged"
          ) {
            counts.skipped += 1;
          }
        } else {
          counts.dryRun += 1;
          const plan = await this.planCompanyReevaluation({ companyId, referenceNow });
          if (plan.outcome === "dry_run_would_apply") {
            counts.hypotheticalApplied += 1;
          } else if (plan.outcome === "dry_run_would_resolve") {
            counts.hypotheticalResolved += 1;
          } else if (plan.outcome === "dry_run_would_proximity") {
            counts.hypotheticalProximity += 1;
          } else if (
            plan.outcome === "policy_exempt" ||
            plan.outcome === "dry_run_open_maintained" ||
            plan.outcome === "open_maintained" ||
            plan.outcome === "unchanged"
          ) {
            counts.skipped += 1;
          } else if (plan.outcome === "evaluation_error") {
            counts.errors += 1;
          }
        }
      } catch (error) {
        counts.errors += 1;
        systemLogger.warn({
          module: "billing",
          event: "billing.financial-suspension.company.failed",
          message: "Financial suspension batch company failed",
          companyId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    };

    if (persist) {
      const cursor =
        await billingFinancialSuspensionRepository.findWorkerCursor(
          BILLING_FINANCIAL_SUSPENSION_DELINQUENCY_WORKER_NAME,
        );
      let afterCompanyId = cursor?.lastCompanyId ?? null;
      let companyIds = await billingFinancialSuspensionRepository.listCompanyIdsForWorkerBatch({
        afterCompanyId,
        limit: batchSize,
      });
      if (companyIds.length === 0 && afterCompanyId != null) {
        afterCompanyId = null;
        companyIds = await billingFinancialSuspensionRepository.listCompanyIdsForWorkerBatch({
          afterCompanyId,
          limit: batchSize,
        });
      }
      for (const companyId of companyIds) {
        await evaluateCompany(companyId);
      }
      if (companyIds.length > 0) {
        await billingFinancialSuspensionRepository.upsertWorkerCursor({
          workerName: BILLING_FINANCIAL_SUSPENSION_DELINQUENCY_WORKER_NAME,
          lastCompanyId: companyIds[companyIds.length - 1] ?? null,
        });
      }
    } else {
      let afterCompanyId: string | null = null;
      for (;;) {
        const companyIds = await billingFinancialSuspensionRepository.listCompanyIdsForWorkerBatch({
          afterCompanyId,
          limit: batchSize,
        });
        if (companyIds.length === 0) {
          break;
        }
        for (const companyId of companyIds) {
          await evaluateCompany(companyId);
        }
        if (companyIds.length < batchSize) {
          break;
        }
        afterCompanyId = companyIds[companyIds.length - 1] ?? null;
      }
    }

    billingFinancialSuspensionMetrics.runCompleted(counts);
    return counts;
  },
};