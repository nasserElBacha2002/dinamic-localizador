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
import { LANDING_FAQ, landingFaqAnswerPlainText } from "../content/landing-editorial";
import { LAUNCH_PROMOTION } from "../content/launch-promotion";
import { HERO_CONTENT, LANDING_SEO } from "../content/landing-content";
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
    assert.match(
      html,
      /<a href="https:\/\/app\.dinamicoperations\.com\/registro\/prueba-gratis">Probá gratis 15 días<\/a>/,
    );
    assert.doesNotMatch(html, /sin tarjeta de cr[eé]dito/i);
    assert.doesNotMatch(html, /href="\/registro/);
    assert.match(html, /href="\/preguntas-frecuentes\/"/);
    assert.doesNotMatch(html, /data-faq-id/);
    assertHomePrerenderNotHiddenByDefaultCss(head);
    assertHomePrerenderHiddenWhenJsEnabled(head);
  });

  it("prerender: oferta, acceso a la solicitud y términos disponibles desde el HTML inicial", () => {
    const html = buildHomePrerenderHtml();
    assert.match(html, /<p>LANZAMIENTO ARGENTINA 2027<\/p>/);
    assert.match(html, /<strong>Los primeros 3 meses gratis<\/strong>/);
    assert.match(html, /El primer mes es de prueba sin compromiso\./);
    assert.match(html, /<a href="#solicitar-demo">Quiero mis 3 meses gratis<\/a>/);
    assert.match(html, /<a href="#terminos-promocion">Términos y Condiciones de la promoción<\/a>/);
    assertHomeInitialHtmlFragmentTargets(html);

    const termsSection = html.match(/<section id="terminos-promocion"[\s\S]*?<\/section>/)?.[0];
    assert.ok(termsSection);
    assert.ok(termsSection.includes(LAUNCH_PROMOTION.termsTitle));
    const clauses = Array.from(
      termsSection.matchAll(/<li><strong>(.*?)<\/strong> (.*?)<\/li>/g),
      ([, label, text]) => ({ label, text }),
    );
    assert.equal(clauses.length, 7);
    assert.deepEqual(clauses, LAUNCH_PROMOTION.terms);
  });

  it("dist: home incluye prerender, canonical y structured data", async (t) => {
    const skip = requireDistOrGate(existsSync(distIndex), "dist home prerender");
    if (skip) {
      t.skip(skip);
      return;
    }
    const built = readFileSync(distIndex, "utf8");
    assert.match(built, /id="home-seo-prerender"/);
    assert.match(
      built,
      /<a href="https:\/\/app\.dinamicoperations\.com\/registro\/prueba-gratis">Probá gratis 15 días<\/a>/,
    );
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
    assertHomePrerenderReactParity(prerender, `${HERO_CONTENT.lead} ${reactText}`);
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

  it("paridad completa de las 10 FAQ entre prerender y DOM", (t) => {
    const skip = requireDistOrGate(existsSync(distFaq), "dist FAQ prerender");
    if (skip) {
      t.skip(skip);
      return;
    }
    assert.equal(LANDING_FAQ.items.length, 10);
    const prerender = readFileSync(distFaq, "utf8");
    assert.match(prerender, /rel="canonical" href="https:\/\/dinamicoperations\.com\/preguntas-frecuentes\/"/);
    assert.doesNotMatch(prerender, /home-seo-prerender|FAQPage/);
    for (const item of LANDING_FAQ.items) {
      const plain = landingFaqAnswerPlainText(item);
      assert.ok(prerender.includes(item.question), `pregunta ${item.id}`);
      const detailBlock =
        prerender.match(new RegExp(`<details data-faq-id="${item.id}"[\\s\\S]*?</details>`))?.[0] ?? "";
      assert.ok(detailBlock, `bloque FAQ prerender ${item.id}`);
      const answerOnly =
        detailBlock.match(/<div class="faq-answer">[\s\S]*?<\/div>/)?.[0] ?? detailBlock;
      const answerText = normalizeFaqAnswerText(stripHtmlForEditorial(answerOnly));
      assert.equal(answerText, normalizeFaqAnswerText(plain), `respuesta completa FAQ ${item.id}`);
    }
    const { container, getByRole } = renderPage(React.createElement(FaqPage));
    assert.ok(getByRole("heading", { level: 1, name: LANDING_FAQ.sectionTitle }));
    assert.equal(container.querySelectorAll("[data-faq-id]").length, 10);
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