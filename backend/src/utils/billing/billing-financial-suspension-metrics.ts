import { systemLogger } from "../system-logs/logger";

type SuspensionRunCounts = Record<string, number>;

export const billingFinancialSuspensionMetrics = {
  runCompleted(counts: SuspensionRunCounts): void {
    systemLogger.info({
      module: "billing",
      event: "billing.financial-suspension.run.completed",
      message: "Financial suspension worker tick completed",
      metadata: counts,
    });
  },

  companyEvaluated(input: { companyId: string; outcome: string }): void {
    systemLogger.info({
      module: "billing",
      event: "billing.financial-suspension.company.evaluated",
      message: "Financial suspension company evaluation",
      companyId: input.companyId,
      metadata: { outcome: input.outcome },
    });
  },

  dryRun(input: { companyId: string; wouldApply: boolean; wouldResolve: boolean }): void {
    systemLogger.info({
      module: "billing",
      event: "billing.financial-suspension.dry-run",
      message: "Financial suspension dry-run decision",
      companyId: input.companyId,
      metadata: {
        wouldApply: input.wouldApply,
        wouldResolve: input.wouldResolve,
      },
    });
  },
};