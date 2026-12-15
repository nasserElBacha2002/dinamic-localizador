import { env } from "../config/env";
import { billingFinancialNotificationService } from "../services/billing/billing-financial-notification.service";
import { runInstrumentedJobTick } from "../utils/system-logs/job-tick";

let intervalHandle: NodeJS.Timeout | null = null;
let isRunning = false;

const runJobSafely = async (): Promise<void> => {
  if (isRunning) {
    console.info("[billing-financial-notification-job] previous run still in progress, skipping tick");
    return;
  }
  if (!env.BILLING_FINANCIAL_NOTIFICATION_WORKER_ENABLED) {
    return;
  }

  isRunning = true;
  try {
    await runInstrumentedJobTick({
      module: "billing",
      jobName: "billing-financial-notification",
      completedEvent: "billing.financial-notification.run.completed",
      failedEvent: "billing.financial-notification.run.failed",
      completedMessage: "Financial notification tick completed",
      failedMessage: "Financial notification job failed",
      run: async () => billingFinancialNotificationService.processDueDeliveries(),
    });
  } finally {
    isRunning = false;
  }
};

export const startBillingFinancialNotificationJob = (): void => {
  if (intervalHandle) {
    return;
  }
  if (!env.BILLING_FINANCIAL_NOTIFICATION_WORKER_ENABLED) {
    console.info("[billing-financial-notification-job] disabled by env");
    return;
  }
  console.info(
    `[billing-financial-notification-job] starting scheduler (every ${env.BILLING_FINANCIAL_NOTIFICATION_WORKER_INTERVAL_MS}ms, dryRun=${env.BILLING_FINANCIAL_NOTIFICATION_DRY_RUN})`,
  );
  void runJobSafely();
  intervalHandle = setInterval(() => {
    void runJobSafely();
  }, env.BILLING_FINANCIAL_NOTIFICATION_WORKER_INTERVAL_MS);
};

export const stopBillingFinancialNotificationJob = (): void => {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
};

export const runBillingFinancialNotificationJobOnce = async (): Promise<void> => {
  await runJobSafely();
};