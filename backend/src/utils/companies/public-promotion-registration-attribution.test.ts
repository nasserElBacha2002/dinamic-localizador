import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizePublicPromotionRegistrationAttribution } from "./public-promotion-registration-attribution";

describe("sanitizePublicPromotionRegistrationAttribution", () => {
  it("normaliza UTM y descarta campos desconocidos", () => {
    const result = sanitizePublicPromotionRegistrationAttribution({
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "launch",
      foo: "bar",
      cta_origin: "commercial_plan",
      signup_landing_path: "/",
    });
    assert.deepEqual(result, {
      signup_source: "google",
      signup_medium: "cpc",
      signup_campaign: "launch",
      cta_origin: "commercial_plan",
      signup_landing_path: "/",
    });
  });

  it("descarta datos personales y valores inválidos sin rechazar el alta", () => {
    assert.equal(
      sanitizePublicPromotionRegistrationAttribution({
        utm_source: "ana@example.com",
        signup_referrer_domain: "https://evil.test/path",
        cta_origin: "unknown_origin",
      }),
      undefined,
    );
    assert.equal(sanitizePublicPromotionRegistrationAttribution("text"), undefined);
    assert.equal(sanitizePublicPromotionRegistrationAttribution([]), undefined);
  });

  it("acepta origen y referente saneados", () => {
    const result = sanitizePublicPromotionRegistrationAttribution({
      signup_source: "direct",
      signup_referrer_domain: "partner.example",
      signup_landing_path: "/software-empresas-limpieza",
    });
    assert.deepEqual(result, {
      signup_source: "direct",
      signup_referrer_domain: "partner.example",
      signup_landing_path: "/software-empresas-limpieza",
    });
  });
});