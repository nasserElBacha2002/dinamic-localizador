type MetricLabels = Record<string, string | number | boolean | undefined>;

const emit = (name: string, labels: MetricLabels = {}): void => {
  console.info(
    JSON.stringify({
      metric: name,
      module: "billing",
      ...labels,
      ts: new Date().toISOString(),
    }),
  );
};

export const billingFinancialNotificationMetrics = {
  obligationGenerated(input: { companyId: string; obligationId: string; idempotentReplay: boolean }) {
    emit("billing.financial-recurring.obligation.generated", input);
  },
  obligationSkipped(input: { companyId: string; subscriptionId: string; reason: string }) {
    emit("billing.financial-recurring.obligation.skipped", input);
  },
  obligationDryRun(input: { companyId: string; subscriptionId: string }) {
    emit("billing.financial-recurring.obligation.dry_run", input);
  },
  recurringRunCompleted(input: Record<string, number>) {
    emit("billing.financial-recurring.run.completed", input);
  },
  notificationEnqueued(input: { companyId: string; kind: string }) {
    emit("billing.financial-notification.enqueued", input);
  },
  notificationSent(input: { companyId: string; kind: string }) {
    emit("billing.financial-notification.sent", input);
  },
  notificationCancelled(input: { companyId: string; kind: string; reason: string }) {
    emit("billing.financial-notification.cancelled", input);
  },
  notificationFailed(input: { companyId: string; kind: string; errorCode: string }) {
    emit("billing.financial-notification.failed", input);
  },
  notificationRetry(input: { companyId: string; kind: string; attemptCount: number }) {
    emit("billing.financial-notification.retry", input);
  },
  notificationRunCompleted(input: Record<string, number>) {
    emit("billing.financial-notification.run.completed", input);
  },
};