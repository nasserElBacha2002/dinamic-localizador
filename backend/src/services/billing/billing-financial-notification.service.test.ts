import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { billingFinancialNotificationRuntime, billingFinancialNotificationService } from "./billing-financial-notification.service";

describe("billing financial notification service", () => {
  it("skips SMTP processing while dry-run is enabled", async () => {
    const original = billingFinancialNotificationRuntime.isDryRun;
    billingFinancialNotificationRuntime.isDryRun = () => true;
  try {
      const counts = await billingFinancialNotificationService.processDueDeliveries(
        new Date("2030-06-01T00:00:00.000Z"),
      );
      assert.deepEqual(counts, {
        sent: 0,
        cancelled: 0,
        failed: 0,
        dryRun: 0,
        retries: 0,
        uncertain: 0,
        stale: 0,
      });
    } finally {
      billingFinancialNotificationRuntime.isDryRun = original;
    }
  });
});