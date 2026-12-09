import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { installGtagSnippet, resetGtagSnippetForTests } from "../analytics/gtag-snippet-dom";
import { resetMarketingEventsForTests, trackMarketingEvent } from "../analytics/marketing-events";
import { isMeasurableDemoSuccess } from "./demo-request-measurement";
import { marketingDemoHoneypotValue } from "./demo-request-honeypot";

function demoRequestEvents(): unknown[][] {
  return (window.dataLayer ?? [])
    .map((entry) => Array.from(entry as ArrayLike<unknown>))
    .filter((command) => command[0] === "event" && command[1] === "demo_request");
}

describe("demo request measurement flow", () => {
  beforeEach(() => {
    resetGtagSnippetForTests();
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

    const apiResult = { delivered: true, outcome: "delivered" as const };
    if (isMeasurableDemoSuccess(apiResult)) {
      trackMarketingEvent("demo_form_submitted", { employee_range: "1-25" });
      trackMarketingEvent("demo_form_submitted", { employee_range: "1-25" });
    }

    assert.equal(demoRequestEvents().length, 1);
  });

  it("no dispara demo_request cuando el backend rechaza spam", () => {
    installGtagSnippet();

    const apiResult = { delivered: false, outcome: "spam_rejected" as const };
    if (isMeasurableDemoSuccess(apiResult)) {
      trackMarketingEvent("demo_form_submitted", { employee_range: "1-25" });
    }

    assert.equal(demoRequestEvents().length, 0);
  });
});