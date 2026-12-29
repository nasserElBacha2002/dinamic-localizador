import { setupDomEnvironment } from "../test/setup-dom";
import { installLayoutPolyfills } from "../test/layout-polyfills";

setupDomEnvironment();
installLayoutPolyfills();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, waitFor } from "@testing-library/react";
import React from "react";
import { buildHomePrerenderHtml } from "../../vite-plugins/home-prerender-html";
import {
  DEMO_OFFER_ONE_LINER,
  LAUNCH_PROMOTION_VS_TRIAL_LINE,
  tryBeforeContractingFaqAnswer,
} from "../content/commercial-offers-copy";
import {
  FAQ_SCHEMA_ID,
  LANDING_FAQ,
  LANDING_FAQ_IDS,
  landingFaqAnswerPlainText,
} from "../content/landing-editorial";
import { WHATSAPP_CONTROL_LEAD } from "../content/landing-content";
import { FaqPage } from "../pages/FaqPage";
import { LandingPage } from "../pages/LandingPage";
import { renderPage } from "../test/render-page";
import { countEditorialWords, stripVisibleHtmlForEditorial } from "./cleaning-landing-editorial-text";
import {
  FAQ_TRIAL_LIMITS,
  formatTrialOfferOneLiner,
  trialIncludeLines,
} from "../content/trial-includes";
import type { PublicCommercialTrialLimits } from "../types/public-commercial-catalog";

/** Piso SEO acordado para el HTML inicial de la home (DIN-698). */
export const HOME_PRERENDER_MIN_WORDS = 421;

const CATALOG_TRIAL_DAYS = 7;

function mockCatalogFetch(t: import("node:test").TestContext, trialDays: number) {
  const env = globalThis as { __VITE_API_URL__?: string };
  env.__VITE_API_URL__ = "https://api.test.local/api";
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/catalog")) {
      return Response.json({
        data: {
          plans: [
            {
              planId: "launch",
              planCode: "LANZAMIENTO",
              planKind: "STANDARD",
              displayName: "Plan Lanzamiento",
              marketingFeatures: ["Soporte"],
              tiers: [{
                tierId: "tier",
                seatMin: 1,
                seatMax: null,
                priceOptions: [{ priceId: "price", billingPeriod: "MONTHLY", amount: "300", currency: "USD" }],
              }],
            },
            {
              planId: "trial",
              offerKind: "TRIAL",
              planKind: "STANDARD",
              displayName: "Prueba",
              marketingFeatures: [],
              trialLimits: {
                durationDays: trialDays,
                seatMax: 12,
                locationMax: 4,
                whatsappDailyTurns: 15,
                whatsappWeeklyTurns: 45,
                whatsappDailyOutbounds: 25,
                whatsappWeeklyOutbounds: 75,
                registrationAvailable: true,
              },
              tiers: [{
                tierId: "trial-tier",
                seatMin: 1,
                seatMax: 12,
                priceOptions: [{ priceId: "trial-price", billingPeriod: "MONTHLY", amount: "0", currency: "USD" }],
              }],
            },
          ],
        },
      });
    }
    if (url.endsWith("/trial-registration")) {
      return Response.json({ data: { enabled: true, available: true } });
    }
    if (url.endsWith("/launch-promotion")) {
      return Response.json({
        data: {
          available: true,
          promotion: {
            billingPlanId: "launch",
            promotionCode: "ARGENTINA_LAUNCH_2027",
            displayName: "Lanzamiento Argentina 2027",
            description: "Referencia",
            referenceMonthlyAmount: "300",
            referenceCurrency: "USD",
            settlementNote: "Transferencia.",
            registrationEligible: true,
            registrationPath: "https://app.example/registro/promocion",
            stages: [
              { stageOrder: 1, stageKind: "TRIAL_NO_COMMITMENT", periodCount: 1, summary: "Mes 1 sin compromiso." },
              { stageOrder: 2, stageKind: "BONIFIED", periodCount: 2, summary: "2 meses bonificados." },
              { stageOrder: 3, stageKind: "PAID_COMMITMENT", periodCount: 12, summary: "12 meses pagos." },
            ],
          },
        },
      });
    }
    return Response.json({ data: { available: false } });
  });
  t.after(() => {
    delete env.__VITE_API_URL__;
  });
}

afterEach(() => {
  cleanup();
});

describe("DIN-698 home clarity y copy unificado", () => {
  it("home solicita el catálogo público una sola vez", async (t) => {
    let catalogCalls = 0;
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "https://api.test.local/api";
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/catalog")) {
        catalogCalls += 1;
        return Response.json({
          data: {
            plans: [{
              planId: "trial",
              offerKind: "TRIAL",
              planKind: "STANDARD",
              displayName: "Prueba",
              marketingFeatures: [],
              trialLimits: {
                durationDays: CATALOG_TRIAL_DAYS,
                seatMax: 12,
                locationMax: 4,
                registrationAvailable: true,
              },
              tiers: [],
            }],
          },
        });
      }
      if (url.endsWith("/trial-registration")) {
        return Response.json({ data: { enabled: true, available: true } });
      }
      if (url.endsWith("/launch-promotion")) {
        return Response.json({ data: { available: false } });
      }
      return Response.json({ data: { available: false } });
    });
    t.after(() => {
      delete env.__VITE_API_URL__;
    });
    renderPage(React.createElement(LandingPage));
    await waitFor(() => {
      assert.equal(catalogCalls, 1);
    });
  });
  it("prerender mantiene piso de palabras y copy de demo/prueba", () => {
    const text = stripVisibleHtmlForEditorial(buildHomePrerenderHtml());
    const words = countEditorialWords(text);
    assert.ok(words >= HOME_PRERENDER_MIN_WORDS, `prerender: ${words} palabras (mínimo ${HOME_PRERENDER_MIN_WORDS})`);
    assert.ok(text.includes(DEMO_OFFER_ONE_LINER));
    assert.ok(text.includes(formatTrialOfferOneLiner(FAQ_TRIAL_LIMITS.durationDays)));
    assert.ok(text.includes(WHATSAPP_CONTROL_LEAD));
    assert.doesNotMatch(text, /15\/45|25\/75|\(45 por semana\)|\(75 por semana\)/);
  });

  it("FAQ estática y funciones de respuesta alinean duración de prueba", () => {
    const launch = LANDING_FAQ.items.find((item) => item.id === LANDING_FAQ_IDS.launchVsStandardTrial);
    const tryBefore = LANDING_FAQ.items.find((item) => item.id === LANDING_FAQ_IDS.tryBeforeContracting);
    assert.ok(launch && tryBefore);
    assert.ok(landingFaqAnswerPlainText(launch).includes(LAUNCH_PROMOTION_VS_TRIAL_LINE));
    assert.equal(
      landingFaqAnswerPlainText(tryBefore),
      landingFaqAnswerPlainText({
        id: LANDING_FAQ_IDS.tryBeforeContracting,
        question: "",
        answer: tryBeforeContractingFaqAnswer(FAQ_TRIAL_LIMITS.durationDays),
      }),
    );
  });

  it("home React: pill antes del H1, trial del catálogo y sin topes WA", async (t) => {
    mockCatalogFetch(t, CATALOG_TRIAL_DAYS);

    const { container } = renderPage(React.createElement(LandingPage));

    await waitFor(() => {
      const heroOffers = container.querySelector("[data-testid='hero-offer-lines']");
      assert.ok(heroOffers?.textContent?.includes(formatTrialOfferOneLiner(CATALOG_TRIAL_DAYS)));
    });

    const pill = container.querySelector("[data-testid='hero-promo-pill']");
    const h1 = container.querySelector("#hero-title");
    assert.ok(pill && h1);
    const copy = pill!.parentElement;
    assert.ok(copy);
    assert.ok(
      Array.from(copy!.children).indexOf(pill!) < Array.from(copy!.children).indexOf(h1!),
      "pill debe ir antes del H1",
    );
    assert.match(pill!.textContent ?? "", /Plan Lanzamiento/i);
    assert.ok(pill!.querySelector("span strong"));
    assert.match(pill!.textContent ?? "", /Lanzamiento 2027 · 3 meses gratis/);

    const includes = container.querySelector("[data-testid='commercial-trial-includes']");
    assert.ok(includes);

    const limits: PublicCommercialTrialLimits = {
      durationDays: CATALOG_TRIAL_DAYS,
      seatMax: 12,
      locationMax: 4,
      whatsappDailyTurns: 15,
      whatsappWeeklyTurns: 45,
      whatsappDailyOutbounds: 25,
      whatsappWeeklyOutbounds: 75,
      registrationAvailable: true,
    };
    await waitFor(() => {
      for (const line of trialIncludeLines(limits)) {
        assert.ok((includes?.textContent ?? "").includes(line), `falta línea Incluye: ${line}`);
      }
    });

    assert.doesNotMatch(container.textContent ?? "", /15\/45|25\/75|\(45 por semana\)|\(75 por semana\)/);
    assert.match(container.textContent ?? "", /Registro de asistencia por WhatsApp incluido en la prueba/);
  });

  it("FAQ React y JSON-LD usan duración del catálogo cuando carga", async (t) => {
    mockCatalogFetch(t, CATALOG_TRIAL_DAYS);
    const schema = document.createElement("script");
    schema.id = FAQ_SCHEMA_ID;
    schema.type = "application/ld+json";
    document.head.appendChild(schema);

    const { container } = renderPage(React.createElement(FaqPage));

    await waitFor(() => {
      const tryBefore = container.querySelector('[data-faq-id="try-before-contracting"]');
      assert.ok(tryBefore?.textContent?.includes(`${CATALOG_TRIAL_DAYS} días`));
    });

    const json = JSON.parse(schema.textContent ?? "{}") as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    const tryBeforeEntity = json.mainEntity.find((e) => e.name === "¿Puedo probarlo antes de contratar?");
    assert.ok(tryBeforeEntity?.acceptedAnswer.text.includes(`${CATALOG_TRIAL_DAYS} días`));
    const includesEntity = json.mainEntity.find((e) => e.name === "¿Qué incluye la prueba?");
    assert.ok(includesEntity?.acceptedAnswer.text.includes(`${CATALOG_TRIAL_DAYS} días de prueba gratis`));
  });
});