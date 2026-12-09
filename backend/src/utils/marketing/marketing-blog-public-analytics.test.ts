import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MARKETING_BLOG_COOKIE_CONSENT_SCRIPT_PATH,
  buildMarketingBlogCookieConsentScriptTag,
  buildMarketingBlogPublicHeadExtras,
} from "./marketing-blog-public-analytics";
import {
  FORBIDDEN_MARKETING_MEASUREMENT_IDS,
  MARKETING_COOKIE_CONSENT_STORAGE_KEY,
  MARKETING_GOOGLE_ADS_ID,
} from "./marketing-public-measurement-ids";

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

  it("usa la misma clave de consentimiento que el sitio marketing", () => {
    const html = buildMarketingBlogPublicHeadExtras({
      ga4MeasurementId: "G-TESTMEASURE",
    });
    assert.match(html, new RegExp(JSON.stringify(MARKETING_COOKIE_CONSENT_STORAGE_KEY)));
    assert.doesNotMatch(html, /dop-cookie-consent/);
  });

  it("aplica consent denied antes del config y solo granted si accepted", () => {
    const html = buildMarketingBlogPublicHeadExtras({
      ga4MeasurementId: "G-TESTMEASURE",
    });
    const defaultAt = html.indexOf("consent','default'");
    const configAt = html.indexOf("'config'");
    assert.ok(defaultAt >= 0 && defaultAt < configAt);
    assert.match(html, /ad_storage.*denied/);
    assert.match(html, /ads_data_redaction/);
    assert.match(html, /=== 'accepted'/);
    const updateAt = html.indexOf("consent','update'");
    const gaConfigAt = html.indexOf("'config',\"G-TESTMEASURE\"");
    assert.ok(updateAt >= 0 && updateAt < gaConfigAt);
  });

  it("configura GA4 y Google Ads en un solo gtag", () => {
    const html = buildMarketingBlogPublicHeadExtras({
      ga4MeasurementId: "G-TESTMEASURE",
    });
    assert.match(html, /'config',"G-TESTMEASURE"/);
    assert.match(html, new RegExp(`'config',${JSON.stringify(MARKETING_GOOGLE_ADS_ID)}`));
    assert.equal(html.match(/googletagmanager\.com\/gtag\/js/g)?.length, 1);
  });

  it("no incluye IDs de medición prohibidos", () => {
    const html = buildMarketingBlogPublicHeadExtras({
      ga4MeasurementId: "G-TESTMEASURE",
      googleSiteVerification: "verify-token-123",
    });
    for (const id of FORBIDDEN_MARKETING_MEASUREMENT_IDS) {
      assert.equal(html.includes(id), false, id);
    }
  });

  it("expone el cargador del banner de cookies del sitio marketing", () => {
    const tag = buildMarketingBlogCookieConsentScriptTag();
    assert.match(tag, new RegExp(`src="${MARKETING_BLOG_COOKIE_CONSENT_SCRIPT_PATH}"`));
    assert.match(tag, /type="module"/);
  });
});
