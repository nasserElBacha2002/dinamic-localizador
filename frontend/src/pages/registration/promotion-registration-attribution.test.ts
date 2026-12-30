import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ATTRIBUTION_SUPPRESSED_PARAM } from "./promotion-registration-attribution.constants";
import { buildPromotionRegistrationAttribution } from "./promotion-registration-attribution";

describe("buildPromotionRegistrationAttribution", () => {
  it("lee UTM de la URL de la app", () => {
    const params = new URLSearchParams(
      "utm_source=google&utm_medium=cpc&utm_campaign=launch&cta_origin=launch_campaign",
    );
    assert.deepEqual(buildPromotionRegistrationAttribution(params), {
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "launch",
      cta_origin: "launch_campaign",
    });
  });

  it("no reconstruye atribución cuando el sitio público marcó suppress", () => {
    const params = new URLSearchParams(`${ATTRIBUTION_SUPPRESSED_PARAM}=1&utm_source=google`);
    assert.equal(buildPromotionRegistrationAttribution(params), undefined);
  });

  it("usa direct cuando no hay campaña ni referente externo", () => {
    const params = new URLSearchParams("");
    const value = buildPromotionRegistrationAttribution(params);
    assert.deepEqual(value, { signup_source: "direct" });
  });
});