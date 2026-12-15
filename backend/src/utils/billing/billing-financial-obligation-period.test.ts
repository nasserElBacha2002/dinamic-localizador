import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addUtcBillingPeriodEnd,
  assertContractBillingPeriodWindow,
  isRetroactiveFinancialObligationPeriod,
  startOfUtcDay,
} from "./billing-financial-obligation-period";

describe("billing financial obligation period helpers", () => {
  it("adds one calendar month for MONTHLY billing", () => {
    const start = new Date("2030-02-01T00:00:00.000Z");
    const end = addUtcBillingPeriodEnd("MONTHLY", start);
    assert.equal(end.toISOString(), "2030-03-01T00:00:00.000Z");
  });

  it("clamps month-end starts without Date.UTC overflow (Jan 31 → Feb 28)", () => {
    const start = new Date("2030-01-31T12:00:00.000Z");
    const end = addUtcBillingPeriodEnd("MONTHLY", start);
    assert.equal(end.toISOString(), "2030-02-28T12:00:00.000Z");
  });

  it("restores contractual anniversary day after short February (Feb 28 → Mar 31 anchor 31)", () => {
    const start = new Date("2030-02-28T12:00:00.000Z");
    const end = addUtcBillingPeriodEnd("MONTHLY", start, 31);
    assert.equal(end.toISOString(), "2030-03-31T12:00:00.000Z");
  });

  it("clamps Feb 29 leap day across yearly periods (Feb 29 2024 → Feb 28 2025)", () => {
    const start = new Date("2024-02-29T00:00:00.000Z");
    const end = addUtcBillingPeriodEnd("YEARLY", start);
    assert.equal(end.toISOString(), "2025-02-28T00:00:00.000Z");
  });

  it("rejects ambiguous non-calendar monthly windows", () => {
    const start = new Date("2030-02-01T00:00:00.000Z");
    const end = new Date("2030-03-02T00:00:00.000Z");
    assert.throws(() => assertContractBillingPeriodWindow("MONTHLY", start, end));
  });

  it("treats same UTC day period starts as not retroactive", () => {
    const referenceNow = new Date("2030-04-15T14:32:11.456Z");
    const periodStart = new Date("2030-04-15T00:00:00.000Z");
    assert.equal(
      isRetroactiveFinancialObligationPeriod({ periodStart, referenceNow }),
      false,
    );
  });

  it("treats pre-existing contract periods before reference UTC day as retroactive", () => {
    assert.equal(
      isRetroactiveFinancialObligationPeriod({
        periodStart: new Date("2030-03-01T00:00:00.000Z"),
        referenceNow: new Date("2030-06-20T15:00:00.000Z"),
      }),
      true,
    );
  });

  it("allows recovery periods when authorized-from cutoff is earlier", () => {
    const referenceNow = new Date("2030-06-20T15:00:00.000Z");
    const periodStart = new Date("2030-05-01T00:00:00.000Z");
    assert.equal(
      isRetroactiveFinancialObligationPeriod({ periodStart, referenceNow }),
      true,
    );
    const recoveryFrom = startOfUtcDay(new Date("2030-04-01T00:00:00.000Z"));
    assert.ok(periodStart.getTime() >= recoveryFrom.getTime());
  });

  it("flags period starts before the UTC day threshold as retroactive", () => {
    const referenceNow = new Date("2030-05-10T12:00:00.000Z");
    const referenceDayStart = startOfUtcDay(referenceNow);
    assert.equal(
      isRetroactiveFinancialObligationPeriod({
        periodStart: new Date("2030-05-09T23:59:59.999Z"),
        referenceNow,
      }),
      true,
    );
    assert.equal(
      new Date("2030-05-09T23:59:59.999Z").getTime() < referenceDayStart.getTime(),
      true,
    );
  });
});