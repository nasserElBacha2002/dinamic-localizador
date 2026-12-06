import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveMarketingBlogIntegrationConfig } from "./marketing-blog-integration-config";

describe("resolveMarketingBlogIntegrationConfig", () => {
  const jwtSecret = "x".repeat(32);

  it("keeps integration off when API is disabled and pepper is empty", () => {
    const resolved = resolveMarketingBlogIntegrationConfig({
      integrationApiRequested: false,
      credentialPepper: "",
      nodeEnv: "production",
      jwtSecret,
    });
    assert.equal(resolved.integrationApiEnabled, false);
    assert.equal(resolved.integrationDisabledDueToMissingPepper, false);
    assert.equal(resolved.credentialPepper.length >= 16, true);
  });

  it("disables integration in production when pepper is missing but API was requested", () => {
    const resolved = resolveMarketingBlogIntegrationConfig({
      integrationApiRequested: true,
      credentialPepper: undefined,
      nodeEnv: "production",
      jwtSecret,
    });
    assert.equal(resolved.integrationApiEnabled, false);
    assert.equal(resolved.integrationDisabledDueToMissingPepper, true);
  });

  it("allows integration in non-production with dev pepper fallback", () => {
    const resolved = resolveMarketingBlogIntegrationConfig({
      integrationApiRequested: true,
      credentialPepper: "   ",
      nodeEnv: "development",
      jwtSecret,
    });
    assert.equal(resolved.integrationApiEnabled, true);
    assert.equal(resolved.integrationDisabledDueToMissingPepper, false);
    assert.match(resolved.credentialPepper, /^dev-marketing-blog-pepper-/);
  });
});