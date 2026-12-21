import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { billingCommercialPromotionHttpService } from "./billing-commercial-promotion-http.service";
import { billingCommercialPromotionClientService } from "./billing-commercial-promotion-client.service";

describe("billingCommercialPromotionClientService", () => {
  it("returns empty portal context when promotion storage is unavailable", async () => {
    mock.method(
      billingCommercialPromotionHttpService,
      "getPrimaryCompanyAdhesionView",
      async () => {
        throw new Error("Invalid object name 'dbo.billing_commercial_promotion_adhesions'.");
      },
    );
    const context = await billingCommercialPromotionClientService.getPortalContext(
      "a1b2c3d4-e5f6-4789-a012-3456789abcde",
    );
    assert.equal(context.adhesion, null);
    assert.equal(context.acceptanceRequired, false);
    mock.restoreAll();
  });

  it("rethrows unexpected portal context failures", async () => {
    mock.method(billingCommercialPromotionHttpService, "getPrimaryCompanyAdhesionView", async () => {
      throw new Error("connection timeout");
    });
    await assert.rejects(
      () =>
        billingCommercialPromotionClientService.getPortalContext(
          "a1b2c3d4-e5f6-4789-a012-3456789abcde",
        ),
      (error: unknown) => error instanceof Error && error.message.includes("connection timeout"),
    );
    mock.restoreAll();
  });
});