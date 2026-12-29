import { setupDomEnvironment } from "../test/setup-dom";
import { installLayoutPolyfills } from "../test/layout-polyfills";

setupDomEnvironment();
installLayoutPolyfills();

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanup } from "@testing-library/react";
import { buildHomeHeadSnippets, buildHomePrerenderHtml } from "../../vite-plugins/home-prerender-html";
import { FAQ_PRIMARY_CTA_LABEL, LANDING_FAQ, LANDING_FAQ_IDS, landingFaqAnswerPlainText } from "../content/landing-editorial";
import { HOME_SETUP_FACT } from "../content/home-faq-content";
import { DEMO_OFFER_ONE_LINER, TRIAL_WHATSAPP_INCLUDED_LINE } from "../content/commercial-offers-copy";
import { FAQ_TRIAL_LIMITS, formatTrialOfferOneLiner } from "../content/trial-includes";
import { HERO_CONTENT, LANDING_SEO, SITUATIONS } from "../content/landing-content";
import { FaqPage } from "../pages/FaqPage";
import { renderPage } from "../test/render-page";
import React from "react";
import { LandingPage } from "../pages/LandingPage";
import {
  assertHomeJsonLdInHtml,
  assertHomePrerenderHiddenWhenJsEnabled,
  assertHomePrerenderNotHiddenByDefaultCss,
  assertHomePrerenderReactParity,
  buildHomeEditorialPlainText,
  extractHomePrerenderArticleText,
  stripHtmlForEditorial,
  validateHomeEditorialText,
} from "./home-landing-editorial-text";
import { requireDistOrGate } from "../test/din-506-gate";
import {
  assertHomeInitialHtmlFragmentTargets,
  assertMarketingInternalLinkFragmentsResolvable,
} from "./home-prerender-fragments";

const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const distIndex = join(websiteRoot, "dist/index.html");
const distFaq = join(websiteRoot, "dist/preguntas-frecuentes/index.html");

afterEach(() => {
  cleanup();
});

describe("home landing SEO (DIN-471)", () => {
  it("prerender incluye H1, PDR, enlace FAQ y reglas CSS sin ocultar el fallback sin JS", () => {
    const previousUrl = process.env.VITE_OPERATIONS_APP_URL;
    const globalEnv = globalThis as { __VITE_OPERATIONS_APP_URL__?: string };
    const previousGlobal = globalEnv.__VITE_OPERATIONS_APP_URL__;
    delete process.env.VITE_OPERATIONS_APP_URL;
    delete globalEnv.__VITE_OPERATIONS_APP_URL__;
    let html: string;
    try {
      html = buildHomePrerenderHtml();
    } finally {
      if (previousUrl === undefined) {
        delete process.env.VITE_OPERATIONS_APP_URL;
      } else {
        process.env.VITE_OPERATIONS_APP_URL = previousUrl;
      }
      if (previousGlobal === undefined) {
        delete globalEnv.__VITE_OPERATIONS_APP_URL__;
      } else {
        globalEnv.__VITE_OPERATIONS_APP_URL__ = previousGlobal;
      }
    }
    const head = buildHomeHeadSnippets();
    const wrapped = `<!doctype html><html><head>${head}</head><body>${html}<div id="root"></div></body></html>`;
    const articleText = extractHomePrerenderArticleText(wrapped);
    validateHomeEditorialText(articleText, "prerender modular");
    assert.match(html, new RegExp(`<h1>${escapeRegex(HERO_CONTENT.title)}</h1>`));
    assert.ok(html.includes(DEMO_OFFER_ONE_LINER));
    assert.ok(html.includes(formatTrialOfferOneLiner(FAQ_TRIAL_LIMITS.durationDays)));
    assert.doesNotMatch(html, /TODO \(Nasser\)|¿De qué depende el precio\?/i);
    assert.doesNotMatch(html, /\(45 por semana\)|\(75 por semana\)|15\/45|25\/75/i);
    assert.doesNotMatch(html, /sin tarjeta de cr[eé]dito/i);
    assert.doesNotMatch(html, /href="\/registro/);
    assert.match(html, /href="\/preguntas-frecuentes\/"/);
    assert.doesNotMatch(html, /data-faq-id/);
    assert.doesNotMatch(html, /id="preguntas-frecuentes-home"|<details/);
    assert.match(html, new RegExp(`<p><strong>${escapeRegex(HOME_SETUP_FACT)}</strong></p>`));
    assert.doesNotMatch(html, /launch-offer-faq/);
    assert.doesNotMatch(html, /launch-offer-hero|promoBar/);
    for (const { title } of SITUATIONS) {
      assert.ok(html.includes(`<h3>${title}</h3>`), title);
    }
    assertHomePrerenderNotHiddenByDefaultCss(head);
    assertHomePrerenderHiddenWhenJsEnabled(head);
  });

  it("dist: home incluye prerender, canonical y structured data", async (t) => {
    const skip = requireDistOrGate(existsSync(distIndex), "dist home prerender");
    if (skip) {
      t.skip(skip);
      return;
    }
    const built = readFileSync(distIndex, "utf8");
    assert.match(built, /id="home-seo-prerender"/);
    assert.ok(built.includes(DEMO_OFFER_ONE_LINER));
    assert.ok(built.includes(formatTrialOfferOneLiner(FAQ_TRIAL_LIMITS.durationDays)));
    assert.doesNotMatch(built, /TODO \(Nasser\)|¿De qué depende el precio\?/i);
    assert.doesNotMatch(built, /\(45 por semana\)|\(75 por semana\)|15\/45|25\/75/i);
    assert.doesNotMatch(built, /sin tarjeta de cr[eé]dito/i);
    assert.doesNotMatch(built, /href="\/registro/);
    assert.match(built, new RegExp(escapeRegex(LANDING_SEO.title)));
    assert.match(built, /rel="canonical" href="https:\/\/dinamicoperations\.com\/"/);
    assertHomeJsonLdInHtml(built);
    assertHomePrerenderNotHiddenByDefaultCss(built);
    assertHomePrerenderHiddenWhenJsEnabled(built);
    validateHomeEditorialText(extractHomePrerenderArticleText(built), "dist index");
  });

  it("paridad prerender vs React (texto principal)", () => {
    const prerender = buildHomePrerenderHtml();
    const { container } = renderPage(React.createElement(LandingPage));
    const main = container.querySelector("main");
    assert.ok(main);
    const reactText = main.textContent ?? "";
    assertHomePrerenderReactParity(
      prerender,
      `${HERO_CONTENT.lead} ${DEMO_OFFER_ONE_LINER} ${formatTrialOfferOneLiner(FAQ_TRIAL_LIMITS.durationDays)} ${reactText}`,
    );
    assert.equal(document.getElementById("home-seo-prerender"), null);
    assert.equal(container.querySelectorAll("h1").length, 1);
  });

  it("editorial plano alcanza mínimo sin inflar", () => {
    const text = buildHomeEditorialPlainText();
    validateHomeEditorialText(text, "fuente editorial");
  });

  it("enlaces de fragmento del HTML inicial apuntan a ids existentes", () => {
    assertMarketingInternalLinkFragmentsResolvable();
    const prerender = buildHomePrerenderHtml();
    const wrapped = `<!doctype html><html><body>${prerender}<div id="root"></div></body></html>`;
    assertHomeInitialHtmlFragmentTargets(wrapped);
  });

  it("DIN-670: paridad de las 15 FAQ entre JSON-LD, prerender y React", (t) => {
    const skip = requireDistOrGate(existsSync(distFaq), "dist FAQ prerender");
    if (skip) {
      t.skip(skip);
      return;
    }
    assert.equal(LANDING_FAQ.items.length, 15);
    const prerender = readFileSync(distFaq, "utf8");
    assert.match(prerender, /rel="canonical" href="https:\/\/dinamicoperations\.com\/preguntas-frecuentes\/"/);
    assert.doesNotMatch(prerender, /home-seo-prerender/);
    const schemaScripts = [...prerender.matchAll(/<script\b[^>]*\btype="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
    assert.equal(schemaScripts.length, 1);
    const schema = JSON.parse(schemaScripts[0][1]);
    assert.equal(schema["@type"], "FAQPage");
    assert.equal(schema["@context"], "https://schema.org");
    assert.equal(schema.mainEntity.length, 15);
    assert.match(prerender, /<a class="faq-primary-cta" href="\/#solicitar-demo">Solicitá una demo<\/a>/);
    for (const [index, item] of LANDING_FAQ.items.entries()) {
      const plain = landingFaqAnswerPlainText(item);
      assert.ok(prerender.includes(item.question), `pregunta ${item.id}`);
      const detailBlock =
        prerender.match(new RegExp(`<details data-faq-id="${item.id}"[\\s\\S]*?</details>`))?.[0] ?? "";
      assert.ok(detailBlock, `bloque FAQ prerender ${item.id}`);
      const answerOnly =
        detailBlock.match(/<div class="faq-answer">[\s\S]*?<\/div>/)?.[0] ?? detailBlock;
      const answerText = normalizeFaqAnswerText(stripHtmlForEditorial(answerOnly));
      assert.equal(answerText, normalizeFaqAnswerText(plain), `respuesta completa FAQ ${item.id}`);
      if (item.id === LANDING_FAQ_IDS.trialIncludes) {
        assert.match(
          answerText,
          new RegExp(
            `^15 días de prueba gratis\\. Hasta 12 colaboradores\\. Hasta 4 ubicaciones operativas\\. ${TRIAL_WHATSAPP_INCLUDED_LINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.$`,
          ),
        );
        assert.doesNotMatch(answerText, /\(45 por semana\)|\(75 por semana\)/);
      } else if (
        item.id === LANDING_FAQ_IDS.launchVsStandardTrial ||
        item.id === LANDING_FAQ_IDS.tryBeforeContracting
      ) {
        assert.match(answerText, /15 días/i);
        assert.doesNotMatch(answerText, /\(45 por semana\)|\(75 por semana\)/);
      } else {
        assert.doesNotMatch(answerText, /15 días/i);
      }
      const summary = detailBlock.match(/<summary>(.*?)<\/summary>/)?.[1] ?? "";
      assert.deepEqual(schema.mainEntity[index], {
        "@type": "Question",
        name: stripHtmlForEditorial(summary),
        acceptedAnswer: { "@type": "Answer", text: answerText },
      });
    }
    const { container, getByRole } = renderPage(React.createElement(FaqPage));
    assert.ok(getByRole("heading", { level: 1, name: LANDING_FAQ.sectionTitle }));
    assert.equal(container.querySelectorAll("[data-faq-id]").length, 15);
    assert.equal(container.querySelector(".faq-primary-cta")?.textContent?.trim(), FAQ_PRIMARY_CTA_LABEL);
    assert.equal(container.querySelectorAll('script[type="application/ld+json"]').length, 0);
    for (const item of LANDING_FAQ.items) {
      const node = container.querySelector(`[data-faq-id="${item.id}"]`);
      assert.ok(node, `React FAQ nodo ${item.id}`);
      assert.ok(node.textContent?.includes(item.question), `React FAQ pregunta ${item.id}`);
      const plain = landingFaqAnswerPlainText(item);
      const answerNode = node.querySelector("p");
      assert.equal(
        normalizeFaqAnswerText(answerNode?.textContent ?? ""),
        normalizeFaqAnswerText(plain),
        `React FAQ respuesta ${item.id}`,
      );
    }
  });

  it("hero, lead y pilares PDR presentes en prerender y React", () => {
    const prerender = buildHomePrerenderHtml();
    assert.ok(prerender.includes(HERO_CONTENT.title));
    assert.ok(prerender.includes(HERO_CONTENT.lead));
    const { container } = renderPage(React.createElement(LandingPage));
    const text = container.textContent ?? "";
    assert.ok(text.includes(HERO_CONTENT.title));
    assert.ok(text.includes(HERO_CONTENT.lead));
    assert.equal(container.querySelectorAll("h1").length, 1);
  });
});

function normalizeFaqAnswerText(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
