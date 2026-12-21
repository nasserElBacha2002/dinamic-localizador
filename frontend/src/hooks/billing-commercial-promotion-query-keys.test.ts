import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { billingCommercialPromotionAuthScope, billingCommercialPromotionQueryKeys } from "./billing-commercial-promotion-query-keys";

describe("billingCommercialPromotionQueryKeys", () => {
  const auth = billingCommercialPromotionAuthScope("user-1", true, null);

  it("includes pagination limit in promotions cache key", () => {
    const defaultLimit = billingCommercialPromotionQueryKeys.promotions(auth, "ACTIVE", 0);
    const explicitLimit = billingCommercialPromotionQueryKeys.promotions(auth, "ACTIVE", 0, 1);
    assert.notDeepEqual(defaultLimit, explicitLimit);
    assert.equal(defaultLimit.at(-1), 25);
    assert.equal(explicitLimit.at(-1), 1);
  });

  it("keeps invalidation prefix stable for platform-billing-promotions", () => {
    const key = billingCommercialPromotionQueryKeys.promotions(auth, "DRAFT", 2, 50);
    assert.ok(key.includes("platform-billing-promotions"));
  });
});