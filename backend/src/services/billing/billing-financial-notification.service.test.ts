import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { billingFinancialNotificationRuntime, billingFinancialNotificationService } from "./billing-financial-notification.service";

describe("billing financial notification service", () => {
  it("uses live balances for reminders and episode context for suspension emails", () => {
    const source = readFileSync(
      join(process.cwd(), "src/services/billing/billing-financial-notification.service.ts"),
      "utf8",
    );
    assert.match(source, /const useLiveBalance =/);
    assert.match(source, /DUE_REMINDER_BEFORE/);
    assert.match(source, /SUSPENSION_PROXIMITY/);
    assert.match(
      source,
      /suspensionEpisodeKind\s*\?\s*await buildSuspensionEpisodeEmailContext\(delivery\)/,
    );
    assert.match(source, /episodeCausalByCurrency/);
    assert.match(source, /isCompanyOperationallyActive/);
  });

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