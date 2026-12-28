import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { COOKIE_CONSENT_STORAGE_KEY } from "../analytics/cookie-consent";
import { installGtagSnippet, resetGtagSnippetForTests } from "../analytics/gtag-snippet-dom";
import {
  LINKEDIN_DEMO_REQUEST_CONVERSION_ID,
  LINKEDIN_PAID_DEMO_REQUEST_CONVERSION_ID,
} from "../analytics/linkedin-insight-ids";
import { resetLinkedInInsightForTests } from "../analytics/linkedin-insight";
import { resetMarketingEventsForTests, trackMarketingEvent } from "../analytics/marketing-events";
import { isMeasurableDemoSuccess } from "./demo-request-measurement";
import { marketingDemoHoneypotValue } from "./demo-request-honeypot";

function demoRequestEvents(): unknown[][] {
  return (window.dataLayer ?? [])
    .map((entry) => Array.from(entry as ArrayLike<unknown>))
    .filter((command) => command[0] === "event" && command[1] === "demo_request");
}

const linkedInTrackCalls: Array<[string, Record<string, unknown>]> = [];

function installLintrkRecorder(): void {
  window.lintrk = (action, payload) => {
    linkedInTrackCalls.push([action, payload]);
  };
}

describe("demo request measurement flow", () => {
  beforeEach(() => {
    localStorage.clear();
    linkedInTrackCalls.length = 0;
    resetGtagSnippetForTests();
    resetLinkedInInsightForTests();
    resetMarketingEventsForTests();
  });

  it("no dispara demo_request cuando autofill llenó el honeypot pero no hubo input confiable", () => {
    const autofillValue = "https://autofill.example";
    const companyWebsite = marketingDemoHoneypotValue(autofillValue, false);
    assert.equal(companyWebsite, "");

    const apiResult = { delivered: true, outcome: "delivered" as const };
    assert.equal(isMeasurableDemoSuccess(apiResult), true);
  });

  it("dispara un solo demo_request en entrega real", () => {
    installGtagSnippet();
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    installLintrkRecorder();

    const apiResult = { delivered: true, outcome: "delivered" as const };
    if (isMeasurableDemoSuccess(apiResult)) {
      trackMarketingEvent("demo_form_submitted", { employee_range: "1-25" });
    }

    assert.equal(demoRequestEvents().length, 1);
    assert.deepEqual(linkedInTrackCalls, [
      ["track", { conversion_id: LINKEDIN_DEMO_REQUEST_CONVERSION_ID }],
      ["track", { conversion_id: LINKEDIN_PAID_DEMO_REQUEST_CONVERSION_ID }],
    ]);

    trackMarketingEvent("demo_form_submitted", { employee_range: "1-25" });
    assert.equal(demoRequestEvents().length, 1);
    assert.equal(linkedInTrackCalls.length, 2);
  });

  it("no dispara demo_request cuando el backend rechaza spam", () => {
    installGtagSnippet();
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    installLintrkRecorder();

    const apiResult = { delivered: false, outcome: "spam_rejected" as const };
    if (isMeasurableDemoSuccess(apiResult)) {
      trackMarketingEvent("demo_form_submitted", { employee_range: "1-25" });
    }

    assert.equal(demoRequestEvents().length, 0);
    assert.equal(linkedInTrackCalls.length, 0);
  });

  it("sin consentimiento de marketing no dispara lintrk aunque haya demo_request", () => {
    installGtagSnippet();
    installLintrkRecorder();

    const apiResult = { delivered: true, outcome: "delivered" as const };
    if (isMeasurableDemoSuccess(apiResult)) {
      trackMarketingEvent("demo_form_submitted", { employee_range: "1-25" });
    }

    assert.equal(demoRequestEvents().length, 1);
    assert.equal(linkedInTrackCalls.length, 0);
    assert.equal(document.querySelector('script[data-dop-linkedin-insight="1"]'), null);
  });
});
