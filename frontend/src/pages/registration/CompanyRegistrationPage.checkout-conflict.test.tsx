import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { afterEach, describe, it } from "node:test";
import { ApiError } from "../../utils/errors";
import { resolveCheckoutOfferRefresh } from "./public-registration-checkout-flow";
import { resolvePublicRegistrationConflict } from "./public-registration-conflict";

afterEach(() => {
  cleanup();
});

/** Full checkout RTL flows live in CompanyRegistrationPage.checkout-interaction.test.tsx (mock.module ordering). */

describe("CompanyRegistration checkout conflict handling", () => {
  it("preserves validation error when price changed but revalidation fails", () => {
    const resolution = resolvePublicRegistrationConflict("PUBLIC_OFFER_PRICE_CHANGED");
    const outcome = resolveCheckoutOfferRefresh(resolution, null);
    assert.equal(outcome.kind, "validation_failed");
  });

  it("requires refreshed offer before review step on price change", () => {
    const resolution = resolvePublicRegistrationConflict("PUBLIC_OFFER_PRICE_CHANGED");
    const offer = { billingPlanId: "p1", amount: "10" };
    const outcome = resolveCheckoutOfferRefresh(resolution, offer);
    assert.equal(outcome.kind, "refreshed");
    if (outcome.kind === "refreshed") {
      assert.match(outcome.userMessage, /condiciones comerciales/i);
    }
  });

  it("maps checkout ApiError codes without auto-submit", () => {
    const err = new ApiError("Precio cambió", "PUBLIC_OFFER_PRICE_CHANGED", 409);
    assert.equal(err.code, "PUBLIC_OFFER_PRICE_CHANGED");
    assert.equal(resolvePublicRegistrationConflict(err.code)?.action, "refresh_offer");
  });
});