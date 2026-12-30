import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { FACILITY_EDITORIAL_PATH, SECURITY_EDITORIAL_PATH } from "../content/editorial-launch-offer";
import { installGtagSnippet, resetGtagSnippetForTests } from "../analytics/gtag-snippet-dom";
import { resetMarketingEventsForTests } from "../analytics/marketing-events";
import { mountEditorialLaunchOffer } from "./mount-editorial-launch-offer";

const promotion = {
  billingPlanId: "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",
  promotionCode: "ARGENTINA_LAUNCH_2027",
  displayName: "Lanzamiento Argentina 2027",
  referenceMonthlyAmount: "500000",
  referenceCurrency: "ARS",
  settlementNote: "Pago de un importe fijo en pesos argentinos por transferencia bancaria.",
  registrationEligible: true,
  registrationPath: "https://app.dinamicoperations.com/registro/promocion?promotionCode=ARGENTINA_LAUNCH_2027",
  stages: [
    { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1: prueba gratuita sin compromiso." },
    { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "Meses siguientes (2): bonificación completa." },
    {
      stageOrder: 3,
      stageKind: "PAID_COMMITMENT",
      periodCount: 12,
      summary: "12 meses pagos con compromiso; pago en pesos argentinos por transferencia bancaria.",
    },
  ],
};

function events(name: string): unknown[][] {
  return (window.dataLayer ?? [])
    .map((entry) => Array.from(entry as ArrayLike<unknown>))
    .filter((command) => command[0] === "event" && command[1] === name);
}

describe("mountEditorialLaunchOffer", () => {
  const env = globalThis as { __VITE_API_URL__?: string };

  afterEach(() => {
    cleanup();
    delete env.__VITE_API_URL__;
    resetGtagSnippetForTests();
    resetMarketingEventsForTests();
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  for (const [path, ctaOrigin] of [
    [SECURITY_EDITORIAL_PATH, "security_hero"],
    [FACILITY_EDITORIAL_PATH, "facility_hero"],
  ] as const) {
    it(`renderiza la promo en ${path} y trackea el CTA con origen ${ctaOrigin}`, async (t) => {
      env.__VITE_API_URL__ = "https://api.test.local/api";
      window.history.replaceState(null, "", path);
      t.mock.method(globalThis, "fetch", async (input: unknown) => {
        if (String(input).endsWith("/launch-promotion")) {
          return Response.json({ data: { available: true, promotion } });
        }
        return new Response(null, { status: 404 });
      });
      const container = document.createElement("div");
      document.body.append(container);
      mountEditorialLaunchOffer(container);
      await waitFor(() => assert.ok(container.textContent?.includes("Lanzamiento Argentina 2027")));
      const cta = container.querySelector('a[href*="promotionCode=ARGENTINA_LAUNCH_2027"]');
      assert.ok(cta);
      assert.equal(cta?.textContent, "Solicitar promoción");
      installGtagSnippet();
      fireEvent.click(cta!);
      assert.equal(events("cta_launch_promotion_click").length, 1);
      assert.deepEqual(events("cta_launch_promotion_click")[0]?.[2], {
        page_path: path,
        cta_origin: ctaOrigin,
        promotion_code: "ARGENTINA_LAUNCH_2027",
      });
    });
  }

  it("no renderiza nada si la promo no está disponible", async (t) => {
    env.__VITE_API_URL__ = "https://api.test.local/api";
    window.history.replaceState(null, "", SECURITY_EDITORIAL_PATH);
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      if (String(input).endsWith("/launch-promotion")) {
        return Response.json({ data: { available: false, promotion: null } });
      }
      return new Response(null, { status: 404 });
    });
    const container = document.createElement("div");
    document.body.append(container);
    mountEditorialLaunchOffer(container);
    await waitFor(() => assert.equal(container.childElementCount, 0));
    assert.equal(container.textContent, "");
  });

  it("no monta en rutas editoriales sin promo", () => {
    env.__VITE_API_URL__ = "https://api.test.local/api";
    window.history.replaceState(null, "", "/soluciones/control-de-asistencia/");
    const container = document.createElement("div");
    mountEditorialLaunchOffer(container);
    assert.equal(container.childElementCount, 0);
  });
});