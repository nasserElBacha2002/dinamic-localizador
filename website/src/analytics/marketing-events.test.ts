import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent";
import { installGtagSnippet, resetGtagSnippetForTests } from "./gtag-snippet-dom";
import { resetMarketingEventsForTests, trackMarketingEvent } from "./marketing-events";

function events(name: string): unknown[][] {
  return (window.dataLayer ?? [])
    .map((entry) => Array.from(entry as ArrayLike<unknown>))
    .filter((command) => command[0] === "event" && command[1] === name);
}

describe("trackMarketingEvent", () => {
  beforeEach(() => {
    localStorage.clear();
    resetGtagSnippetForTests();
    resetMarketingEventsForTests();
  });

  it("sin gtag no encola el evento para enviarlo después", () => {
    trackMarketingEvent("demo_form_submitted", {
      employee_range: "1-25",
      email: "ana@empresa.com",
    });
    installGtagSnippet();
    assert.equal(events("demo_request").length, 0);
  });

  it("manda demo_request, cta_demo_click y demo_form_start en los tres estados de consentimiento", () => {
    for (const choice of [null, "rejected", "accepted"] as const) {
      localStorage.clear();
      resetGtagSnippetForTests();
      resetMarketingEventsForTests();
      if (choice) {
        localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, choice);
      }
      installGtagSnippet();
      trackMarketingEvent("cta_demo_click", { location: "hero", planId: "plan-secret", email: "ana@empresa.com" });
      trackMarketingEvent("demo_form_start");
      trackMarketingEvent("demo_form_start");
      trackMarketingEvent("demo_form_submitted", {
        employee_range: "101-500",
        email: "ana@empresa.com",
        fullName: "Ana Pérez",
        phone: "111",
        company: "Acme",
        serviceLocations: "Centro y norte",
        delivered: true,
      });
      trackMarketingEvent("demo_form_submitted", { employee_range: "101-500", email: "otra@empresa.com" });

      assert.equal(events("demo_request").length, 1, choice ?? "unset");
      assert.equal(events("demo_form_start").length, 1, choice ?? "unset");
      assert.equal(events("cta_demo_click").length, 1, choice ?? "unset");
      assert.deepEqual(events("demo_request")[0]?.[2], {
        page_path: "/",
        cta_origin: "hero",
        employee_range: "101-500",
      });
      const serialized = JSON.stringify(events("demo_request").concat(events("cta_demo_click")));
      for (const secret of ["ana@empresa.com", "Ana Pérez", "Acme", "111", "Centro y norte", "plan-secret", "generate_lead", "send_to"]) {
        assert.equal(serialized.includes(secret), false, secret);
      }
    }
  });

  it("envía cta_launch_promotion_click con origen y código de campaña", () => {
    installGtagSnippet();
    trackMarketingEvent("cta_launch_promotion_click", {
      location: "launch_campaign",
      promotionCode: "ARGENTINA_LAUNCH_2027",
    });
    assert.equal(events("cta_launch_promotion_click").length, 1);
    assert.deepEqual(events("cta_launch_promotion_click")[0]?.[2], {
      page_path: "/",
      cta_origin: "launch_campaign",
      promotion_code: "ARGENTINA_LAUNCH_2027",
    });
  });

  for (const [path, origin] of [
    ["/casos-de-uso/gestion-de-empresas-de-seguridad-privada/", "security_hero"],
    ["/casos-de-uso/gestion-de-servicios-de-mantenimiento/", "facility_hero"],
  ] as const) {
    it(`acepta cta_launch_promotion_click con origen ${origin}`, () => {
      window.history.replaceState(null, "", path);
      installGtagSnippet();
      trackMarketingEvent("cta_launch_promotion_click", {
        location: origin,
        promotionCode: "ARGENTINA_LAUNCH_2027",
      });
      assert.deepEqual(events("cta_launch_promotion_click")[0]?.[2], {
        page_path: path,
        cta_origin: origin,
        promotion_code: "ARGENTINA_LAUNCH_2027",
      });
    });
  }

  it("un rango libre o un origen libre no viajan en el payload", () => {
    installGtagSnippet();
    trackMarketingEvent("demo_form_submitted", {
      employee_range: "Juan Pérez juan@empresa.com",
      cta_origin: "escribime a juan@empresa.com",
      company: "Empresa Libre",
    });
    const params = events("demo_request")[0]?.[2] as Record<string, string>;
    assert.equal(params.employee_range, undefined);
    assert.equal(params.cta_origin, "form");
    assert.equal(JSON.stringify(params).includes("juan@empresa.com"), false);
    assert.equal(JSON.stringify(params).includes("Empresa Libre"), false);
    assert.equal(events("generate_lead").length, 0);
  });
});
