import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import {
  buildRegistrationInitialObligationSchedule,
  shouldGenerateRegistrationInitialObligation,
} from "./public-registration-initial-obligation";

setupUnitTestEnv();

const term = (overrides: Partial<BillingSubscriptionTerm> = {}): BillingSubscriptionTerm => ({
  id: "term-1",
  billingSubscriptionId: "sub-1",
  agreedAmount: "100.000000",
  currency: "USD",
  billingPeriod: "MONTHLY",
  priceKind: "REGULAR",
  seatMin: 1,
  seatMax: 10,
  billingPlanId: null,
  billingPlanTierId: null,
  billingPlanPriceId: null,
  effectiveFrom: "2030-02-01T00:00:00.000Z",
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
  createdAt: "2030-02-01T00:00:00.000Z",
  ...overrides,
});

describe("public-registration-initial-obligation", () => {
  it("skips trial and exempt companies", () => {
    assert.equal(
      shouldGenerateRegistrationInitialObligation({
        policy: {
          companyId: "c1",
          isExempt: false,
          exemptionReason: null,
          requiresPayment: true,
        },
        term: term({ contractKind: "STANDARD_TRIAL" }),
      }),
      false,
    );
    assert.equal(
      shouldGenerateRegistrationInitialObligation({
        policy: {
          companyId: "c1",
          isExempt: true,
          exemptionReason: "demo",
          requiresPayment: false,
        },
        term: term(),
      }),
      false,
    );
  });

  it("builds monthly schedule with configured due offset", () => {
    const schedule = buildRegistrationInitialObligationSchedule({
      term: term(),
      billingPeriod: "MONTHLY",
    });
    assert.equal(schedule.contractPeriodStart.toISOString(), "2030-02-01T00:00:00.000Z");
    assert.equal(schedule.contractPeriodEnd.toISOString(), "2030-03-01T00:00:00.000Z");
    assert.equal(schedule.dueAt.toISOString(), "2030-02-08T00:00:00.000Z");
  });

  it("builds yearly schedule end", () => {
    const schedule = buildRegistrationInitialObligationSchedule({
      term: term(),
      billingPeriod: "YEARLY",
    });
    assert.equal(schedule.contractPeriodEnd.toISOString(), "2031-02-01T00:00:00.000Z");
  });
});