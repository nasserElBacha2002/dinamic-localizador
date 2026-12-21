import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BILLING_LAUNCH_FIXED_MONTHLY_USD, BILLING_LAUNCH_PLAN_CODE } from "../../constants/billing-launch-plan";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";

describe("Argentina 2027 promotion fixture", () => {
  it("stays inactive and describes the fifteen-month launch offer", () => {
    assert.equal(ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode, "ARGENTINA_LAUNCH_2027");
    assert.equal(ARGENTINA_LAUNCH_2027_FIXTURE.status, "DRAFT");
    assert.equal(ARGENTINA_LAUNCH_2027_FIXTURE.activation, "INACTIVE_FIXTURE_ONLY");
    assert.equal(ARGENTINA_LAUNCH_2027_FIXTURE.billingPlanCode, BILLING_LAUNCH_PLAN_CODE);
    assert.equal(ARGENTINA_LAUNCH_2027_FIXTURE.billingPlanCode, "LANZAMIENTO");
    assert.equal(ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency, "USD");
    assert.equal(ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount, BILLING_LAUNCH_FIXED_MONTHLY_USD);
    assert.deepEqual(
      ARGENTINA_LAUNCH_2027_FIXTURE.stages.map((stage) => stage.periodCount),
      [1, 2, 12],
    );
    assert.equal(
      ARGENTINA_LAUNCH_2027_FIXTURE.stages.reduce((total, stage) => total + stage.periodCount, 0),
      15,
    );
  });

  it("is not seeded by the promotion migration", () => {
    const migration = readFileSync(
      join(process.cwd(), "..", "database", "migrations", "197_billing_commercial_promotions.sql"),
      "utf8",
    );
    const rollback = readFileSync(
      join(
        process.cwd(),
        "..",
        "database",
        "migrations",
        "rollback",
        "197_billing_commercial_promotions_rollback.sql",
      ),
      "utf8",
    );
    assert.equal(migration.includes("ARGENTINA_LAUNCH_2027"), false);
    assert.equal(rollback.includes("ARGENTINA_LAUNCH_2027"), false);
    assert.equal(/INSERT\s+INTO\s+dbo\.billing_commercial_promotions/i.test(migration), false);
  });
});
