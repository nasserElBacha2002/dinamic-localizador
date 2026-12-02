import { env } from "../config/env";
import { commercialTrialReminderService } from "../services/billing/commercial-trial-reminder.service";
import { runInstrumentedJobTick } from "../utils/system-logs/job-tick";

let intervalHandle: NodeJS.Timeout | null = null;
let isRunning = false;

const runJobSafely = async (): Promise<void> => {
  if (isRunning) {
    console.info("[commercial-trial-reminder-job] previous run still in progress, skipping tick");
    return;
  }
  if (!env.BILLING_TRIAL_REMINDER_WORKER_ENABLED) {
    return;
  }

  isRunning = true;
  try {
    await runInstrumentedJobTick({
      module: "billing",
      jobName: "commercial-trial-reminder",
      completedEvent: "billing.trial-reminder.run.completed",
      failedEvent: "billing.trial-reminder.run.failed",
      completedMessage: "Commercial trial reminder tick completed",
      failedMessage: "Commercial trial reminder job failed",
      run: async () => commercialTrialReminderService.processDueReminders(),
    });
  } finally {
    isRunning = false;
  }
};

export const startCommercialTrialReminderJob = (): void => {
  if (intervalHandle) {
    return;
  }
  if (!env.BILLING_TRIAL_REMINDER_WORKER_ENABLED) {
    console.info("[commercial-trial-reminder-job] disabled by env");
    return;
  }
  console.info(
    `[commercial-trial-reminder-job] starting scheduler (every ${env.BILLING_TRIAL_REMINDER_WORKER_INTERVAL_MS}ms, dryRun=${env.BILLING_TRIAL_REMINDER_DRY_RUN})`,
  );
  void runJobSafely();
  intervalHandle = setInterval(() => {
    void runJobSafely();
  }, env.BILLING_TRIAL_REMINDER_WORKER_INTERVAL_MS);
};

export const stopCommercialTrialReminderJob = (): void => {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
};

export const runCommercialTrialReminderJobOnce = async (): Promise<void> => {
  await runJobSafely();
};