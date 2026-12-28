import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent";
import { startCookieConsent } from "./cookie-consent-controller";
import { resetCookieBannerForTests } from "./cookie-consent-banner";
import {
  LINKEDIN_DEMO_REQUEST_CONVERSION_ID,
  LINKEDIN_INSIGHT_SCRIPT_SRC,
  LINKEDIN_PAID_DEMO_REQUEST_CONVERSION_ID,
} from "./linkedin-insight-ids";
import {
  loadLinkedInInsightTag,
  resetLinkedInInsightForTests,
  trackLinkedInDemoRequestConversion,
} from "./linkedin-insight";
import { applyMeasurementChoice } from "./measurement-consent";

function lintrkCalls(): Array<[string, Record<string, unknown>]> {
  const fn = window.lintrk as { q?: Array<[string, Record<string, unknown>]> } | undefined;
  return fn?.q ?? [];
}

describe("LinkedIn Insight Tag", () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    resetCookieBannerForTests();
    resetLinkedInInsightForTests();
  });

  it("sin consentimiento no inserta script ni stub de lintrk", () => {
    loadLinkedInInsightTag();
    assert.equal(document.querySelector('script[data-dop-linkedin-insight="1"]'), null);
    assert.equal(window.lintrk, undefined);
    trackLinkedInDemoRequestConversion();
    assert.equal(lintrkCalls().length, 0);
  });

  it("con consentimiento aceptado carga el script una sola vez", () => {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    loadLinkedInInsightTag();
    loadLinkedInInsightTag();
    const script = document.querySelector('script[data-dop-linkedin-insight="1"]');
    assert.equal(script?.getAttribute("src"), LINKEDIN_INSIGHT_SCRIPT_SRC);
    assert.equal(document.querySelectorAll('script[data-dop-linkedin-insight="1"]').length, 1);
    assert.ok(Array.isArray(window._linkedin_data_partner_ids));
  });

  it("rechazar elimina el script y el stub", () => {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    loadLinkedInInsightTag();
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "rejected");
    applyMeasurementChoice("rejected");
    assert.equal(document.querySelector('script[data-dop-linkedin-insight="1"]'), null);
    assert.equal(window.lintrk, undefined);
  });

  it("rechazar borra cookies li_* de medición en nuestro dominio", () => {
    document.cookie = "li_sugr=1; path=/";
    document.cookie = "dop_session=keep; path=/";
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "rejected");
    applyMeasurementChoice("rejected");
    assert.equal(document.cookie.includes("li_sugr"), false);
    assert.equal(document.cookie.includes("dop_session=keep"), true);
  });

  it("startCookieConsent carga LinkedIn solo con aceptación previa", () => {
    startCookieConsent();
    assert.equal(document.querySelector('script[data-dop-linkedin-insight="1"]'), null);

    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    resetLinkedInInsightForTests();
    startCookieConsent();
    assert.equal(document.querySelector('script[data-dop-linkedin-insight="1"]')?.getAttribute("src"), LINKEDIN_INSIGHT_SCRIPT_SRC);
  });

  it("trackLinkedInDemoRequestConversion exige consentimiento y lintrk", () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    window.lintrk = (action, payload) => {
      calls.push([action, payload]);
    };

    trackLinkedInDemoRequestConversion();
    assert.equal(calls.length, 0);

    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "rejected");
    trackLinkedInDemoRequestConversion();
    assert.equal(calls.length, 0);

    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    trackLinkedInDemoRequestConversion();
    assert.deepEqual(calls, [
      ["track", { conversion_id: LINKEDIN_DEMO_REQUEST_CONVERSION_ID }],
      ["track", { conversion_id: LINKEDIN_PAID_DEMO_REQUEST_CONVERSION_ID }],
    ]);

    delete window.lintrk;
    trackLinkedInDemoRequestConversion();
    assert.deepEqual(calls, [
      ["track", { conversion_id: LINKEDIN_DEMO_REQUEST_CONVERSION_ID }],
      ["track", { conversion_id: LINKEDIN_PAID_DEMO_REQUEST_CONVERSION_ID }],
    ]);
  });
});
