import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createBillingAdminRequestIntent,
  stableCatalogPayloadDigest,
} from "../../../utils/billing-commercial-admin-request-key";

describe("catalog mutation intent (adminRequestKey retry semantics)", () => {
  it("reuses the same adminRequestKey until cleared", () => {
    const intent = createBillingAdminRequestIntent();
    const scope = {
      operation: "PUBLISH_PRICE" as const,
      resourceId: "tier-1",
      payload: { amount: "10", currency: "USD" },
    };
    const first = intent.begin(scope);
    const retry = intent.begin(scope);
    assert.equal(first, retry);
    intent.clear();
    const afterClear = intent.begin(scope);
    assert.notEqual(first, afterClear);
  });

  it("binds digest to payload field order", () => {
    assert.equal(
      stableCatalogPayloadDigest({ amount: "1", currency: "USD" }),
      stableCatalogPayloadDigest({ currency: "USD", amount: "1" }),
    );
  });
});