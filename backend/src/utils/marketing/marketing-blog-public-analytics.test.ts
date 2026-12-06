import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMarketingBlogPublicHeadExtras } from "./marketing-blog-public-analytics";

describe("marketing blog public analytics head extras", () => {
  it("is empty when analytics options are unset", () => {
    assert.equal(
      buildMarketingBlogPublicHeadExtras({
        ga4MeasurementId: null,
        googleSiteVerification: null,
      }),
      "",
    );
  });

  it("emits verification meta and GA4 loader when configured", () => {
    const html = buildMarketingBlogPublicHeadExtras({
      ga4MeasurementId: "G-TESTMEASURE",
      googleSiteVerification: "verify-token-123",
    });
    assert.match(html, /google-site-verification/);
    assert.match(html, /verify-token-123/);
    assert.match(html, /G-TESTMEASURE/);
    assert.match(html, /consent','default'/);
  });
});