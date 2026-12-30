import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { standardTrialVsLaunchPromotionFaqAnswer } from "../content/commercial-offers-copy";
import { LANDING_FAQ_IDS, LANDING_INTERNAL_LINKS } from "../content/landing-editorial";
import { renderLandingFaqHtml } from "../content/landing-prerender-blocks";
import { requireDistOrGate } from "../test/din-506-gate";

const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const distFaq = join(websiteRoot, "dist/preguntas-frecuentes/index.html");

describe("DIN-762: enlace a condiciones de campaña desde FAQ", () => {
  it("apunta Ver condiciones de la campaña a /#comercial en copy y enlaces internos", () => {
    const segments = standardTrialVsLaunchPromotionFaqAnswer();
    const campaignLink = segments.find((segment) => segment.type === "link" && segment.label === "Ver condiciones de la campaña");
    assert.ok(campaignLink && campaignLink.type === "link");
    assert.equal(campaignLink.href, "/#comercial");
    assert.equal(campaignLink.label, "Ver condiciones de la campaña");
    assert.equal(LANDING_INTERNAL_LINKS.lanzamientoArgentina2027, "/#comercial");
  });

  it("el prerender de FAQ no enlaza a la ruta legacy sin publicar", () => {
    const html = renderLandingFaqHtml();
    assert.match(html, /href="\/#comercial">Ver condiciones de la campaña<\/a>/);
    assert.doesNotMatch(html, /lanzamiento-argentina-2027/);
    assert.doesNotMatch(html, new RegExp(`data-faq-id="${LANDING_FAQ_IDS.launchVsStandardTrial}"[\\s\\S]*lanzamiento-argentina-2027`));
  });

  it("dist: preguntas-frecuentes no contiene enlaces internos a la URL legacy", (t) => {
    const skip = requireDistOrGate(existsSync(distFaq), "dist FAQ DIN-762");
    if (skip) {
      t.skip(skip);
      return;
    }
    const built = readFileSync(distFaq, "utf8");
    assert.match(built, /href="\/#comercial">Ver condiciones de la campaña<\/a>/);
    assert.doesNotMatch(built, /lanzamiento-argentina-2027/);
  });
});