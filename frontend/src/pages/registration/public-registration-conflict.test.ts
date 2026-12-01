import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolvePublicRegistrationConflict } from "./public-registration-conflict";

describe("resolvePublicRegistrationConflict", () => {
  it("maps price changed to offer refresh", () => {
    const resolution = resolvePublicRegistrationConflict("PUBLIC_OFFER_PRICE_CHANGED");
    assert.equal(resolution?.action, "refresh_offer");
  });

  it("maps unavailable offer codes to plan restart", () => {
    assert.equal(
      resolvePublicRegistrationConflict("PUBLIC_OFFER_PLAN_UNAVAILABLE")?.action,
      "restart_plan",
    );
    assert.equal(
      resolvePublicRegistrationConflict("PUBLIC_OFFER_PRICE_UNAVAILABLE")?.action,
      "restart_plan",
    );
  });

  it("returns null for unrelated codes", () => {
    assert.equal(resolvePublicRegistrationConflict("PUBLIC_REGISTRATION_EMAIL_IN_USE"), null);
  });
});