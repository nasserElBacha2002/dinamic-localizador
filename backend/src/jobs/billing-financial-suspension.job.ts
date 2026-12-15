import { env } from "../config/env";
import { billingFinancialSuspensionService } from "../services/billing/billing-financial-suspension.service";
import { runInstrumentedJobTick } from "../utils/system-logs/job-tick";

let intervalHandle: NodeJS.Timeout | null = null;
let isRunning = false;

const runJobSafely = async (): Promise<void> => {
  if (isRunning) {
    console.info("[billing-financial-suspension-job] previous run still in progress, skipping tick");
    return;
  }
  if (!env.BILLING_FINANCIAL_SUSPENSION_WORKER_ENABLED) {
    return;
  }

  isRunning = true;
  try {
    await runInstrumentedJobTick({
      module: "billing",
      jobName: "billing-financial-suspension",
      completedEvent: "billing.financial-suspension.run.completed",
      failedEvent: "billing.financial-suspension.run.failed",
      completedMessage: "Financial suspension tick completed",
      failedMessage: "Financial suspension job failed",
      run: async () => billingFinancialSuspensionService.processBatch(),
    });
  } finally {
    isRunning = false;
  }
};

export const startBillingFinancialSuspensionJob = (): void => {
  if (intervalHandle) {
    return;
  }
  if (!env.BILLING_FINANCIAL_SUSPENSION_WORKER_ENABLED) {
    console.info("[billing-financial-suspension-job] disabled by env");
    return;
  }
  console.info(
    `[billing-financial-suspension-job] starting scheduler (every ${env.BILLING_FINANCIAL_SUSPENSION_WORKER_INTERVAL_MS}ms, dryRun=${env.BILLING_FINANCIAL_SUSPENSION_DRY_RUN}, enforcement=${env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED})`,
  );
  void runJobSafely();
  intervalHandle = setInterval(() => {
    void runJobSafely();
  }, env.BILLING_FINANCIAL_SUSPENSION_WORKER_INTERVAL_MS);
};

export const stopBillingFinancialSuspensionJob = (): void => {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
};

export const runBillingFinancialSuspensionJobOnce = async (): Promise<void> => {
  await runJobSafely();
};