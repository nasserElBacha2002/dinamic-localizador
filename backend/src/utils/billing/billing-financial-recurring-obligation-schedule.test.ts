import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BillingSubscription } from "../../types/billing-subscription";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import { computeNextRecurringPeriodCandidates } from "./billing-financial-recurring-obligation-schedule";
import { parseContractInstant, startOfUtcDay } from "./billing-financial-obligation-period";

const subscription = (partial?: Partial<BillingSubscription>): BillingSubscription => ({
  id: "00000000-0000-4000-8000-000000000101",
  companyId: "00000000-0000-4000-8000-000000000201",
  billingPlanId: "00000000-0000-4000-8000-000000000301",
  billingPlanTierId: null,
  subscriptionStatus: "ACTIVE",
  effectiveFrom: "2030-01-15T00:00:00.000Z",
  effectiveTo: null,
  endedAt: null,
  adminRequestKey: null,
  adminRequestIdempotencyDigest: null,
  createdAt: "2030-01-15T00:00:00.000Z",
  updatedAt: "2030-01-15T00:00:00.000Z",
  ...partial,
});

const paidTerm = (partial?: Partial<BillingSubscriptionTerm>): BillingSubscriptionTerm => ({
  id: "00000000-0000-4000-8000-000000000401",
  billingSubscriptionId: "00000000-0000-4000-8000-000000000101",
  agreedAmount: "100.000000",
  currency: "USD",
  billingPeriod: "MONTHLY",
  priceKind: "FIXED",
  seatMin: 1,
  seatMax: 10,
  billingPlanId: null,
  billingPlanTierId: null,
  billingPlanPriceId: null,
  effectiveFrom: "2030-01-15T00:00:00.000Z",
  effectiveTo: null,
  cancelledAt: null,
  commercialReference: null,
  commercialBenefitKind: null,
  commercialBenefitBaseAmount: null,
  commercialBenefitDiscountPercent: null,
  commercialBenefitDiscountAmount: null,
  commercialBenefitReason: null,
  contractKind: "STANDARD_PAID",
  createdByUserId: null,
  adminRequestKey: null,
  adminRequestIdempotencyDigest: null,
  createdAt: "2030-01-15T00:00:00.000Z",
  ...partial,
});

describe("billing financial recurring obligation schedule", () => {
  it("computes monthly renewal from last obligation end (Jan 31 anchor → Mar 31)", () => {
    const terms = [paidTerm({ effectiveFrom: "2030-01-31T12:00:00.000Z" })];
    const latestEnd = parseContractInstant("2030-02-28T12:00:00.000Z");
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: subscription({ effectiveFrom: "2030-01-31T12:00:00.000Z" }),
      terms,
      latestObligationPeriodEnd: latestEnd,
      hasAnyObligation: true,
      resolveTermAt: () => terms[0],
      referenceNow: new Date("2030-03-15T00:00:00.000Z"),
    });
    assert.equal(candidates.length, 1);
    assert.equal(
      candidates[0].contractPeriodStart.toISOString(),
      "2030-02-28T12:00:00.000Z",
    );
    assert.equal(
      candidates[0].contractPeriodEnd.toISOString(),
      "2030-03-31T12:00:00.000Z",
    );
    assert.equal(candidates[0].contractAnniversaryAnchorDay, 31);
  });

  it("does not propose future periods before subscription start", () => {
    const terms = [paidTerm()];
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: subscription(),
      terms,
      latestObligationPeriodEnd: null,
      hasAnyObligation: false,
      resolveTermAt: () => terms[0],
      referenceNow: parseContractInstant("2030-01-10T00:00:00.000Z"),
    });
    assert.equal(candidates.length, 0);
  });

  it("skips historical periods without recovery authorization", () => {
    const terms = [paidTerm({ effectiveFrom: "2020-01-01T00:00:00.000Z" })];
    const referenceNow = new Date("2030-06-15T00:00:00.000Z");
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: subscription({ effectiveFrom: "2020-01-01T00:00:00.000Z" }),
      terms,
      latestObligationPeriodEnd: new Date("2020-06-01T00:00:00.000Z"),
      hasAnyObligation: true,
      resolveTermAt: () => terms[0],
      referenceNow,
      maxCandidates: 1,
    });
    assert.equal(candidates.length, 1);
    const todayStart = startOfUtcDay(referenceNow).getTime();
    assert.ok(candidates[0].contractPeriodStart.getTime() < todayStart + 32 * 24 * 60 * 60 * 1000);
    assert.ok(candidates[0].contractPeriodEnd.getTime() > todayStart);
    assert.ok(candidates[0].contractPeriodStart.getTime() > Date.parse("2021-01-01T00:00:00.000Z"));
  });

  it("returns no candidates when latest obligation period end is still in the future", () => {
    const terms = [paidTerm({ effectiveFrom: "2030-01-01T00:00:00.000Z" })];
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: subscription({ effectiveFrom: "2030-01-01T00:00:00.000Z" }),
      terms,
      latestObligationPeriodEnd: new Date("2030-08-01T00:00:00.000Z"),
      hasAnyObligation: true,
      resolveTermAt: () => terms[0],
      referenceNow: new Date("2030-06-01T00:00:00.000Z"),
    });
    assert.equal(candidates.length, 0);
  });

  it("recovers billable periods from cutoff forward when latest obligation predates recovery", () => {
    const terms = [paidTerm({ effectiveFrom: "2020-01-01T00:00:00.000Z" })];
    const recovery = parseContractInstant("2030-03-01T00:00:00.000Z");
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: subscription({ effectiveFrom: "2020-01-01T00:00:00.000Z" }),
      terms,
      latestObligationPeriodEnd: new Date("2020-06-01T00:00:00.000Z"),
      hasAnyObligation: true,
      resolveTermAt: () => terms[0],
      referenceNow: new Date("2030-06-01T00:00:00.000Z"),
      recoveryAuthorizedFrom: recovery,
      maxCandidates: 2,
    });
    assert.equal(candidates.length, 2);
    assert.ok(
      candidates[0].contractPeriodStart.getTime() >= recovery.getTime(),
      "first recovered period must start on or after recovery cutoff",
    );
    assert.equal(
      candidates[1].contractPeriodStart.toISOString(),
      candidates[0].contractPeriodEnd.toISOString(),
    );
    assert.notEqual(
      candidates[0].contractPeriodStart.toISOString(),
      "2030-05-01T00:00:00.000Z",
      "must not jump directly to the period aligned with referenceNow",
    );
  });

  it("proposes periods from subscription anniversary when no obligations exist yet", () => {
    const terms = [paidTerm({ effectiveFrom: "2027-01-01T00:00:00.000Z" })];
    const referenceNow = new Date("2027-06-15T00:00:00.000Z");
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: subscription({ effectiveFrom: "2027-01-01T00:00:00.000Z" }),
      terms,
      latestObligationPeriodEnd: null,
      hasAnyObligation: false,
      resolveTermAt: () => terms[0],
      referenceNow,
      maxCandidates: 6,
    });
    assert.ok(candidates.length >= 5, "expected Jan–May anniversary periods before referenceNow");
    assert.equal(
      candidates[0].contractPeriodStart.toISOString(),
      "2027-01-01T00:00:00.000Z",
    );
    assert.equal(
      candidates[4].contractPeriodStart.toISOString(),
      "2027-05-01T00:00:00.000Z",
    );
  });

  it("respects recovery cutoff for legacy subs without obligations", () => {
    const terms = [paidTerm({ effectiveFrom: "2020-01-01T00:00:00.000Z" })];
    const recovery = parseContractInstant("2030-01-01T00:00:00.000Z");
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: subscription({ effectiveFrom: "2020-01-01T00:00:00.000Z" }),
      terms,
      latestObligationPeriodEnd: null,
      hasAnyObligation: false,
      resolveTermAt: () => terms[0],
      referenceNow: new Date("2030-06-01T00:00:00.000Z"),
      recoveryAuthorizedFrom: recovery,
      maxCandidates: 1,
    });
    assert.equal(candidates.length, 1);
    assert.ok(
      candidates[0].contractPeriodStart.getTime() >= recovery.getTime(),
      "first generated period must start on or after recovery cutoff",
    );
  });
});