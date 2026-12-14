import sql from "mssql";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import {
  BILLING_FINANCIAL_SUSPENSION_DELINQUENCY_WORKER_NAME,
} from "../../constants/billing-financial-suspension";
import { billingFinancialSuspensionRepository } from "../../repositories/billing/billing-financial-suspension.repository";
import type { CompanyFinancialSuspensionHistory } from "../../types/billing-financial-suspension";
import type { FinancialSuspensionDetailedView, FinancialSuspensionPublicView } from "../../types/billing-financial-suspension";
import { evaluateCompanyMorosity } from "../../utils/billing/billing-financial-morosity-policy";
import { lockCompanyFinancialScopesInOrder } from "../../utils/billing/billing-financial-scope";
import { billingFinancialSuspensionMetrics } from "../../utils/billing/billing-financial-suspension-metrics";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import { billingCommercialModalityService } from "./billing-commercial-modality.service";
import { billingFinancialNotificationService } from "./billing-financial-notification.service";
import { systemLogger } from "../../utils/system-logs/logger";

const movementLockTimeout = (message: string) =>
  new AppError(409, "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT", message);

export const billingFinancialSuspensionRuntime = {
  isDryRun: () => env.BILLING_FINANCIAL_SUSPENSION_DRY_RUN,
  workerEnabled: () => env.BILLING_FINANCIAL_SUSPENSION_WORKER_ENABLED,
  batchSize: () => env.BILLING_FINANCIAL_SUSPENSION_BATCH_SIZE,
  graceDays: () => env.BILLING_FINANCIAL_SUSPENSION_GRACE_DAYS,
  proximityLeadDays: () => env.BILLING_FINANCIAL_SUSPENSION_PROXIMITY_LEAD_DAYS,
};

const isEnforcementEnabled = (): boolean => {
  const raw = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
};

const primaryObligationId = (
  eligible: Array<{ obligationId: string }>,
): string | undefined => eligible[0]?.obligationId;

export const billingFinancialSuspensionService = {
  async listCompanySuspensionHistory(companyId: string): Promise<CompanyFinancialSuspensionHistory> {
    const history = await billingFinancialSuspensionRepository.listHistoryByCompany(companyId);
    const active =
      history.find((row) => row.resolvedAt == null && row.suspensionCause === "AUTOMATIC_DELINQUENCY") ??
      null;
    return { active, history };
  },

  buildPublicView(active: CompanyFinancialSuspensionHistory["active"]): FinancialSuspensionPublicView {
    return {
      active: active != null,
      startedAt: active?.startedAt ?? null,
    };
  },

  buildDetailedView(
    active: CompanyFinancialSuspensionHistory["active"],
  ): FinancialSuspensionDetailedView {
    return {
      ...this.buildPublicView(active),
      obligations:
        active?.obligations.map((row) => ({
          obligationId: row.obligationId,
          pendingBalance: row.snapshotPendingBalance,
          currency: row.snapshotCurrency,
          dueAt: row.snapshotDueAt,
        })) ?? [],
    };
  },

  async reevaluateCompanyInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      referenceNow?: Date;
      source?: "worker" | "payment";
    },
  ): Promise<void> {
    const source = input.source ?? "payment";
    if (billingFinancialSuspensionRuntime.isDryRun()) {
      return;
    }
    if (source === "worker" && !billingFinancialSuspensionRuntime.workerEnabled()) {
      return;
    }
    if (!isEnforcementEnabled()) {
      return;
    }

    const referenceNow = input.referenceNow ?? new Date();
    const policy = await billingCommercialModalityService.resolveCompanyBillingPolicyInTransaction(
      transaction,
      input.companyId,
      referenceNow,
    );
    if (policy.isExempt || !policy.requiresPayment) {
      return;
    }

    const scopes = await lockCompanyFinancialScopesInOrder(
      transaction,
      input.companyId,
      movementLockTimeout("No se pudo evaluar la suspensión financiera. Reintentá."),
    );
    const morosity = evaluateCompanyMorosity({
      scopes: [...scopes.values()],
      referenceNow,
      graceDays: billingFinancialSuspensionRuntime.graceDays(),
      proximityLeadDays: billingFinancialSuspensionRuntime.proximityLeadDays(),
    });

    if (morosity.hasEvaluationError) {
      systemLogger.warn({
        module: "billing",
        event: "billing.financial-suspension.evaluation-failed",
        message: "Financial suspension skipped due to obligation evaluation error",
        companyId: input.companyId,
      });
      return;
    }

    const open =
      await billingFinancialSuspensionRepository.findOpenAutomaticByCompanyInTransaction(
        transaction,
        input.companyId,
      );

    if (morosity.eligible.length > 0) {
      const obligationLinks = morosity.eligible.map((row) => ({
        obligationId: row.obligationId,
        snapshotPendingBalance: row.pendingBalance,
        snapshotCurrency: row.currency,
        snapshotDueAt: parseContractInstant(row.dueAt),
      }));

      if (open) {
        await billingFinancialSuspensionRepository.linkObligationsInTransaction(transaction, {
          suspensionId: open.id,
          companyId: input.companyId,
          obligations: obligationLinks,
        });
        billingFinancialSuspensionMetrics.companyEvaluated({
          companyId: input.companyId,
          outcome: "open_refreshed",
        });
        return;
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
      await billingFinancialSuspensionRepository.linkObligationsInTransaction(transaction, {
        suspensionId: inserted.id,
        companyId: input.companyId,
        obligations: obligationLinks,
      });
      const obligationId = primaryObligationId(morosity.eligible);
      await billingFinancialNotificationService.enqueueSuspensionAppliedInTransaction(transaction, {
        companyId: input.companyId,
        billingFinancialObligationId: obligationId ?? null,
        scheduledAt: startedAt,
        eventPendingBalance: morosity.eligible[0]?.pendingBalance ?? null,
      });
      billingFinancialSuspensionMetrics.companyEvaluated({
        companyId: input.companyId,
        outcome: "applied",
      });
      return;
    }

    if (open) {
      await billingFinancialSuspensionRepository.resolveInTransaction(transaction, {
        suspensionId: open.id,
        companyId: input.companyId,
        resolvedAt: referenceNow,
        resolutionCause: "AUTOMATIC_DEBT_CLEARED",
      });
      await billingFinancialNotificationService.enqueueSuspensionResolvedInTransaction(transaction, {
        companyId: input.companyId,
        scheduledAt: referenceNow,
      });
      billingFinancialSuspensionMetrics.companyEvaluated({
        companyId: input.companyId,
        outcome: "resolved",
      });
      return;
    }

    if (morosity.proximity.length > 0) {
      const lead = morosity.proximity[0];
      await billingFinancialNotificationService.enqueueSuspensionProximityInTransaction(transaction, {
        companyId: input.companyId,
        billingFinancialObligationId: lead.obligationId,
        scheduledAt: referenceNow,
        eventPendingBalance: lead.pendingBalance,
      });
      billingFinancialSuspensionMetrics.companyEvaluated({
        companyId: input.companyId,
        outcome: "proximity_notified",
      });
    }
  },

  async processBatch(referenceNow: Date = new Date()): Promise<Record<string, number>> {
    const counts = {
      evaluated: 0,
      applied: 0,
      resolved: 0,
      proximity: 0,
      skipped: 0,
      dryRun: 0,
      errors: 0,
    };

    if (!billingFinancialSuspensionRuntime.workerEnabled()) {
      billingFinancialSuspensionMetrics.runCompleted(counts);
      return counts;
    }

    const batchSize = billingFinancialSuspensionRuntime.batchSize();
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
      counts.evaluated += 1;
      const pool = getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        await this.reevaluateCompanyInTransaction(transaction, {
          companyId,
          referenceNow,
          source: "worker",
        });
        await transaction.commit();
      } catch (error) {
        counts.errors += 1;
        try {
          await transaction.rollback();
        } catch {
          // preserve root
        }
        systemLogger.warn({
          module: "billing",
          event: "billing.financial-suspension.company.failed",
          message: "Financial suspension batch company failed",
          companyId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (billingFinancialSuspensionRuntime.isDryRun()) {
      counts.dryRun += counts.evaluated;
    }

    await billingFinancialSuspensionRepository.upsertWorkerCursor({
      workerName: BILLING_FINANCIAL_SUSPENSION_DELINQUENCY_WORKER_NAME,
      lastCompanyId: companyIds[companyIds.length - 1] ?? null,
    });

    billingFinancialSuspensionMetrics.runCompleted(counts);
    return counts;
  },
};