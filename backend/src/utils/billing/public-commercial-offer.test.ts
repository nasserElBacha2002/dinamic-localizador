import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { BILLING_TRIAL_PLAN_CODE } from "../../constants/billing-trial";
import { AppError } from "../../errors/app-error";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { validatePublicCommercialOfferSelection } from "./public-commercial-offer";

const PLAN_ID = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const TIER_ID = "b1b2c3d4-e5f6-4789-a012-3456789abcde";
const PRICE_ID = "c1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("validatePublicCommercialOfferSelection", () => {
  beforeEach(() => {
    mock.reset();
  });

  it("rejects CUSTOM plans for public checkout", async () => {
    mock.method(billingPlanRepository, "findById", async () => ({
      id: PLAN_ID,
      isActive: true,
      isPublicForNewSubscription: true,
      planKind: "CUSTOM",
      displayName: "Personalizado",
    }));
    await assert.rejects(
      () =>
        validatePublicCommercialOfferSelection({
          billingPlanId: PLAN_ID,
          billingPlanTierId: TIER_ID,
          billingPlanPriceId: PRICE_ID,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_OFFER_PLAN_UNAVAILABLE");
        return true;
      },
    );
  });

  it("rejects the published trial plan for paid public checkout", async () => {
    mock.method(billingPlanRepository, "findById", async () => ({
      id: PLAN_ID,
      planCode: BILLING_TRIAL_PLAN_CODE,
      isActive: true,
      isPublicForNewSubscription: true,
      planKind: "STANDARD",
      displayName: "Prueba gratuita",
    }));
    await assert.rejects(
      () =>
        validatePublicCommercialOfferSelection({
          billingPlanId: PLAN_ID,
          billingPlanTierId: TIER_ID,
          billingPlanPriceId: PRICE_ID,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_OFFER_PLAN_UNAVAILABLE");
        return true;
      },
    );
  });
});