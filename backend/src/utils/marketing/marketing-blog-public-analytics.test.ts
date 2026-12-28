import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
// Imports exclusivos del test: el build conserva rootDir en backend/src.
import {
  COOKIE_CONSENT_STORAGE_KEY,
  LEGACY_COOKIE_CONSENT_STORAGE_KEY,
} from "../../../../website/src/analytics/cookie-consent-key";
import { readCookieConsent, writeCookieConsent } from "../../../../website/src/analytics/cookie-consent";
import { GA4_MEASUREMENT_ID, GTAG_BOOT_SOURCE } from "../../../../website/src/analytics/gtag-snippet";
import {
  MARKETING_BLOG_COOKIE_CONSENT_SCRIPT_PATH,
  buildMarketingBlogCookieConsentScriptTag,
  buildMarketingBlogPublicHeadExtras,
} from "./marketing-blog-public-analytics";
import {
  FORBIDDEN_MARKETING_MEASUREMENT_IDS,
  MARKETING_COOKIE_CONSENT_STORAGE_KEY,
  MARKETING_GOOGLE_ADS_ID,
  MARKETING_LEGACY_COOKIE_CONSENT_STORAGE_KEY,
} from "./marketing-public-measurement-ids";

function runBoot(source: string, localStorage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}, pathname = "/blog/"): unknown[][] {
  const window = { dataLayer: [] as ArrayLike<unknown>[], location: { pathname } };
  runInNewContext(source, { window, localStorage });
  return JSON.parse(JSON.stringify(window.dataLayer.map((entry) => Array.from(entry))));
}

function blogBoot(): string {
  const html = buildMarketingBlogPublicHeadExtras({
    ga4MeasurementId: GA4_MEASUREMENT_ID,
    cspNonce: "test-nonce",
  });
  const boot = html.match(/<script data-dop-gtag-loader nonce="test-nonce">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(boot);
  return boot;
}

function mockStorage(values = new Map<string, string>()) {
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

function assertBoot(commands: unknown[][], choice: string | null) {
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
  const value = choice === "accepted" ? "granted" : "denied";
  assert.deepEqual(updates, choice === null ? [] : [
    ["consent", "update", {
      ad_storage: value, ad_user_data: value, ad_personalization: value, analytics_storage: value,
    }],
  ]);
  assert.equal(commands.slice(configAt).some((command) => command[1] === "update"), false);
  assert.deepEqual(commands.filter((command) => command[0] === "config"), [
    ["config", GA4_MEASUREMENT_ID],
    ["config", MARKETING_GOOGLE_ADS_ID],
  ]);
  assert.equal(commands.some((command) => command[1] === "page_view"), false);
}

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

  it("declara y usa las mismas dos claves de consentimiento que website", () => {
    assert.equal(MARKETING_COOKIE_CONSENT_STORAGE_KEY, COOKIE_CONSENT_STORAGE_KEY);
    assert.equal(MARKETING_LEGACY_COOKIE_CONSENT_STORAGE_KEY, LEGACY_COOKIE_CONSENT_STORAGE_KEY);
    assert.ok(blogBoot().includes(JSON.stringify(COOKIE_CONSENT_STORAGE_KEY)));
    assert.ok(blogBoot().includes(JSON.stringify(LEGACY_COOKIE_CONSENT_STORAGE_KEY)));
  });

  for (const [canonical, legacy, choice, savedCanonical, savedLegacy] of [
      [null, null, null, null, null],
      ["accepted", null, "accepted", "accepted", null],
      ["rejected", null, "rejected", "rejected", null],
      [null, "accepted", "accepted", "accepted", null],
      [null, "rejected", "rejected", "rejected", null],
      ["accepted", "rejected", "accepted", "accepted", null],
      ["rejected", "accepted", "rejected", "rejected", null],
      ["rejected", "invalid", "rejected", "rejected", null],
      ["invalid", "rejected", "rejected", "rejected", null],
      ["invalid", "invalid", null, "invalid", "invalid"],
  ] as const) {
    it(`aplica la elección antes de gtag config y conserva el estado al recargar: ${canonical}/${legacy}`, () => {
      const storage = mockStorage();
      if (canonical !== null) storage.setItem(COOKIE_CONSENT_STORAGE_KEY, canonical);
      if (legacy !== null) storage.setItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY, legacy);
      const boot = blogBoot();

      for (let load = 0; load < 2; load++) {
        assertBoot(runBoot(boot, storage), choice);
        assert.equal(storage.getItem(COOKIE_CONSENT_STORAGE_KEY), savedCanonical);
        assert.equal(storage.getItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY), savedLegacy);
      }
    });
  }

  for (const method of ["getItem", "setItem", "removeItem"] as const) {
    it(`completa el arranque si localStorage.${method} falla`, () => {
      const storage = mockStorage(new Map([[LEGACY_COOKIE_CONSENT_STORAGE_KEY, "rejected"]]));
      assertBoot(runBoot(blogBoot(), {
        ...storage,
        [method]: () => { throw new Error("Storage unavailable"); },
      }), method === "getItem" ? null : "rejected");
      assert.equal(storage.getItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY), "rejected");
      assert.equal(storage.getItem(COOKIE_CONSENT_STORAGE_KEY), method === "removeItem" ? "rejected" : null);
    });
  }

  it("comparte la elección entre home, índice del blog y artículo en ambas direcciones", (t) => {
    const storage = mockStorage(new Map([[LEGACY_COOKIE_CONSENT_STORAGE_KEY, "accepted"]]));
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
    t.after(() => {
      if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
      else Reflect.deleteProperty(globalThis, "localStorage");
    });
    const blog = blogBoot();

    assertBoot(runBoot(GTAG_BOOT_SOURCE, storage, "/"), "accepted");
    assertBoot(runBoot(blog, storage, "/blog/"), "accepted");
    assertBoot(runBoot(blog, storage, "/blog/inventarios/"), "accepted");

    storage.removeItem(COOKIE_CONSENT_STORAGE_KEY);
    storage.setItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY, "rejected");
    assertBoot(runBoot(blog, storage, "/blog/inventarios/"), "rejected");
    assertBoot(runBoot(blog, storage, "/blog/"), "rejected");
    assertBoot(runBoot(GTAG_BOOT_SOURCE, storage, "/"), "rejected");
    assert.equal(readCookieConsent(), "rejected");
    assert.equal(storage.getItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY), null);

    writeCookieConsent("accepted");
    assertBoot(runBoot(blog, storage, "/blog/"), "accepted");
    writeCookieConsent("rejected");
    assertBoot(runBoot(GTAG_BOOT_SOURCE, storage, "/"), "rejected");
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
