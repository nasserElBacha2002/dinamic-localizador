import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveCheckoutOfferRefresh } from "./public-registration-checkout-flow";

describe("resolveCheckoutOfferRefresh", () => {
  it("returns refreshed when offer revalidation succeeds", () => {
    const outcome = resolveCheckoutOfferRefresh(
      { action: "refresh_offer", userMessage: "Revisá el resumen." },
      { billingPlanId: "p1" },
    );
    assert.equal(outcome.kind, "refreshed");
    if (outcome.kind === "refreshed") {
      assert.equal(outcome.userMessage, "Revisá el resumen.");
    }
  });

  it("returns validation_failed when revalidation fails so checkout error is not reused", () => {
    const outcome = resolveCheckoutOfferRefresh(
      { action: "refresh_offer", userMessage: "Revisá el resumen." },
      null,
    );
    assert.equal(outcome.kind, "validation_failed");
  });

  it("ignores non refresh resolutions", () => {
    assert.equal(
      resolveCheckoutOfferRefresh({ action: "restart_plan", userMessage: "x" }, null).kind,
      "not_applicable",
    );
  });
});