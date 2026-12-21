import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPromotionPortalStorageUnavailable } from "./billing-commercial-promotion-portal-storage";

describe("billing commercial promotion portal storage detection", () => {
  it("only treats missing promotion tables as soft-degrade", () => {
    assert.equal(
      isPromotionPortalStorageUnavailable(
        new Error("Invalid object name 'dbo.billing_commercial_promotion_adhesions'."),
      ),
      true,
    );
    assert.equal(isPromotionPortalStorageUnavailable(new Error("connection timeout")), false);
    assert.equal(isPromotionPortalStorageUnavailable(new Error("Invalid object name 'dbo.users'.")), false);
  });
});