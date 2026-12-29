import { setupDomEnvironment } from "../test/setup-dom";
import { installLayoutPolyfills } from "../test/layout-polyfills";

setupDomEnvironment();
installLayoutPolyfills();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup } from "@testing-library/react";
import React from "react";
import { buildHomePrerenderHtml } from "../../vite-plugins/home-prerender-html";
import {
  DEMO_OFFER_ONE_LINER,
  LAUNCH_PROMOTION_VS_TRIAL_LINE,
  TRIAL_OFFER_ONE_LINER,
  tryBeforeContractingFaqAnswer,
} from "../content/commercial-offers-copy";
import { LANDING_FAQ, LANDING_FAQ_IDS, landingFaqAnswerPlainText } from "../content/landing-editorial";
import { LandingPage } from "../pages/LandingPage";
import { renderPage } from "../test/render-page";
import { countEditorialWords, stripVisibleHtmlForEditorial } from "./cleaning-landing-editorial-text";

/** Piso SEO acordado para el HTML inicial de la home (DIN-698). */
export const HOME_PRERENDER_MIN_WORDS = 421;

afterEach(() => {
  cleanup();
});

describe("DIN-698 home clarity y copy unificado", () => {
  it("prerender mantiene piso de palabras y copy de demo/prueba", () => {
    const text = stripVisibleHtmlForEditorial(buildHomePrerenderHtml());
    const words = countEditorialWords(text);
    assert.ok(words >= HOME_PRERENDER_MIN_WORDS, `prerender: ${words} palabras (mínimo ${HOME_PRERENDER_MIN_WORDS})`);
    assert.ok(text.includes(DEMO_OFFER_ONE_LINER));
    assert.ok(text.includes(TRIAL_OFFER_ONE_LINER));
    assert.doesNotMatch(text, /15\/45|25\/75|\(45 por semana\)|\(75 por semana\)/);
  });

  it("FAQ y prerender comparten respuestas de demo/prueba/promo", () => {
    const launch = LANDING_FAQ.items.find((item) => item.id === LANDING_FAQ_IDS.launchVsStandardTrial);
    const tryBefore = LANDING_FAQ.items.find((item) => item.id === LANDING_FAQ_IDS.tryBeforeContracting);
    assert.ok(launch && tryBefore);
    assert.ok(landingFaqAnswerPlainText(launch).includes(LAUNCH_PROMOTION_VS_TRIAL_LINE));
    assert.equal(
      landingFaqAnswerPlainText(tryBefore),
      landingFaqAnswerPlainText({
        id: LANDING_FAQ_IDS.tryBeforeContracting,
        question: "",
        answer: tryBeforeContractingFaqAnswer(),
      }),
    );
  });

  it("home React no muestra topes micro de WhatsApp en la tarjeta trial", async (t) => {
    const env = globalThis as { __VITE_API_URL__?: string };
    env.__VITE_API_URL__ = "https://api.test.local/api";
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = String(input);
      if (url.endsWith("/catalog")) {
        return Response.json({
          data: {
            plans: [{
              planId: "trial",
              offerKind: "TRIAL",
              planKind: "STANDARD",
              displayName: "Prueba",
              marketingFeatures: [],
              trialLimits: {
                durationDays: 15,
                seatMax: 12,
                locationMax: 4,
                whatsappDailyTurns: 15,
                whatsappWeeklyTurns: 45,
                whatsappDailyOutbounds: 25,
                whatsappWeeklyOutbounds: 75,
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
      return Response.json({ data: { available: false } });
    });
    t.after(() => {
      delete env.__VITE_API_URL__;
    });

    const { container } = renderPage(React.createElement(LandingPage));
    assert.doesNotMatch(container.textContent ?? "", /15\/45|25\/75|\(45 por semana\)|\(75 por semana\)/);
  });
});