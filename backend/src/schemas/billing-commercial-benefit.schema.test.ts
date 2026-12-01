import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { registerCommercialBenefitSchema } from "./billing-commercial-benefit.schema";

const basePayload = {
  benefitKind: "PERCENT_DISCOUNT" as const,
  finalAgreedAmount: "90.000000",
  currency: "USD",
  billingPeriod: "MONTHLY" as const,
  seatMin: 1,
  effectiveFrom: "2026-01-01T12:00:00.000Z",
  reason: "Promo test",
};

describe("registerCommercialBenefitSchema discountPercent", () => {
  it("accepts percent at 100", () => {
    const parsed = registerCommercialBenefitSchema.safeParse({
      ...basePayload,
      discountPercent: "100",
    });
    assert.equal(parsed.success, true);
  });

  it("rejects percent above 100 at schema ingress", () => {
    const parsed = registerCommercialBenefitSchema.safeParse({
      ...basePayload,
      discountPercent: "100.0001",
    });
    assert.equal(parsed.success, false);
  });

  it("rejects syntactically invalid percent", () => {
    const parsed = registerCommercialBenefitSchema.safeParse({
      ...basePayload,
      discountPercent: "abc",
    });
    assert.equal(parsed.success, false);
  });
});