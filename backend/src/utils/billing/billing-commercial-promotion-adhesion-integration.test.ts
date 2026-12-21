import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../../services/billing/billing-commercial-promotion-argentina-2027.fixture";
import { buildAdhesionConditions } from "./billing-commercial-promotion-policy";
import {
  assertPromotionConditionsAcceptable,
  listPromotionAcceptanceBlockers,
} from "./billing-commercial-promotion-adhesion-integration";

const PLAN_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PROMOTION_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

describe("billing commercial promotion adhesion integration guards", () => {
  it("lists blockers when cancellation policy is undefined", () => {
    const built = buildAdhesionConditions({
      promotionId: PROMOTION_ID,
      promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      billingPlanId: PLAN_ID,
      billingPlanCode: "LANZAMIENTO",
      referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
      referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
      stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
      effectiveStartOn: "2027-02-01",
    });
    const blockers = listPromotionAcceptanceBlockers(built.snapshot);
    assert.ok(blockers.some((line) => line.includes("cancelación")));
    assert.throws(
      () => assertPromotionConditionsAcceptable(built.snapshot),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_ACCEPTANCE_CONDITIONS_INCOMPLETE",
    );
  });

  it("accepts conditions when cancellation policy is defined", () => {
    const built = buildAdhesionConditions({
      promotionId: PROMOTION_ID,
      promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      billingPlanId: PLAN_ID,
      billingPlanCode: "LANZAMIENTO",
      referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
      referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
      stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
      effectiveStartOn: "2027-02-01",
      cancellationPolicy: { kind: "NONE" },
    });
    assert.equal(listPromotionAcceptanceBlockers(built.snapshot).length, 0);
    assert.doesNotThrow(() => assertPromotionConditionsAcceptable(built.snapshot));
  });
});