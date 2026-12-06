import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMarketingBlogPublicHeadExtras } from "../utils/marketing/marketing-blog-public-analytics";

describe("marketing blog public GA4 head extras", () => {
  it("includes nonce on inline gtag bootstrap when provided", () => {
    const html = buildMarketingBlogPublicHeadExtras({
      ga4MeasurementId: "G-UNITTEST01",
      cspNonce: "test-nonce-value",
    });
    assert.match(html, /nonce="test-nonce-value"/);
    assert.match(html, /googletagmanager\.com/);
  });
});