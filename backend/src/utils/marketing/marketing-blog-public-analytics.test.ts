import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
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

  it("aplica el default y la elección guardada antes de configurar ambas etiquetas", () => {
    const html = buildMarketingBlogPublicHeadExtras({ ga4MeasurementId: "G-TESTMEASURE" });
    const boot = html.match(/<script data-dop-gtag-loader>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(boot);

    for (const choice of [null, "accepted", "rejected"]) {
      const window = { dataLayer: [] as ArrayLike<unknown>[] };
      runInNewContext(boot, { window, localStorage: { getItem: () => choice } });
      const commands: unknown[][] = JSON.parse(JSON.stringify(window.dataLayer.map((entry) => Array.from(entry))));
      assert.deepEqual(commands.slice(0, 3), [
        ["consent", "default", {
          ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
          analytics_storage: "granted", wait_for_update: 500,
        }],
        ["set", "ads_data_redaction", true],
        ["set", "url_passthrough", true],
      ]);
      const configAt = commands.findIndex((command) => command[0] === "config");
      const updates = commands.filter((command) => command[1] === "update");
      if (choice === null) {
        assert.deepEqual(updates, []);
      } else {
        const value = choice === "accepted" ? "granted" : "denied";
        assert.deepEqual(commands.slice(3, configAt - 1), [["consent", "update", {
          ad_storage: value, ad_user_data: value, ad_personalization: value, analytics_storage: value,
        }]]);
        assert.equal(updates.length, 1);
      }
    }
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
