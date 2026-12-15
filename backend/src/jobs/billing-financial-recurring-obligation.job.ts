import { env } from "../config/env";
import { billingFinancialRecurringObligationService } from "../services/billing/billing-financial-recurring-obligation.service";
import { runInstrumentedJobTick } from "../utils/system-logs/job-tick";

let intervalHandle: NodeJS.Timeout | null = null;
let isRunning = false;

const runJobSafely = async (): Promise<void> => {
  if (isRunning) {
    console.info("[billing-financial-recurring-obligation-job] previous run still in progress, skipping tick");
    return;
  }
  if (!env.BILLING_FINANCIAL_RECURRING_OBLIGATION_WORKER_ENABLED) {
    return;
  }

  isRunning = true;
  try {
    await runInstrumentedJobTick({
      module: "billing",
      jobName: "billing-financial-recurring-obligation",
      completedEvent: "billing.financial-recurring.run.completed",
      failedEvent: "billing.financial-recurring.run.failed",
      completedMessage: "Financial recurring obligation tick completed",
      failedMessage: "Financial recurring obligation job failed",
      run: async () => billingFinancialRecurringObligationService.processDueRenewals(),
    });
  } finally {
    isRunning = false;
  }
};

export const startBillingFinancialRecurringObligationJob = (): void => {
  if (intervalHandle) {
    return;
  }
  if (!env.BILLING_FINANCIAL_RECURRING_OBLIGATION_WORKER_ENABLED) {
    console.info("[billing-financial-recurring-obligation-job] disabled by env");
    return;
  }
  console.info(
    `[billing-financial-recurring-obligation-job] starting scheduler (every ${env.BILLING_FINANCIAL_RECURRING_OBLIGATION_WORKER_INTERVAL_MS}ms, dryRun=${env.BILLING_FINANCIAL_RECURRING_OBLIGATION_DRY_RUN})`,
  );
  void runJobSafely();
  intervalHandle = setInterval(() => {
    void runJobSafely();
  }, env.BILLING_FINANCIAL_RECURRING_OBLIGATION_WORKER_INTERVAL_MS);
};

export const stopBillingFinancialRecurringObligationJob = (): void => {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
};

export const runBillingFinancialRecurringObligationJobOnce = async (): Promise<void> => {
  await runJobSafely();
};