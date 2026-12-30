import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { applyMeasurementChoice } from "./measurement-consent";
import {
  resetRememberedCookieConsentForTests,
  writeCookieConsent,
} from "./cookie-consent";
import { captureInitialCampaign } from "./campaign-attribution";
import {
  ATTRIBUTION_SUPPRESSED_PARAM,
  capturePromotionEntryContextIfNeeded,
  decoratePromotionRegistrationAnchor,
  redrawPromotionRegistrationLinks,
  registerPromotionLinkAttribution,
  resetPromotionLinkAttributionForTests,
} from "./promotion-link-attribution";

describe("promotion-link-attribution", () => {
  beforeEach(() => {
    localStorage.clear();
    window.sessionStorage.clear();
    resetRememberedCookieConsentForTests();
    resetPromotionLinkAttributionForTests();
    document.body.innerHTML = "";
    document.body.className = "";
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    resetPromotionLinkAttributionForTests();
  });

  it("decorates promotion links with campaign, origin and promotionCode cuando aceptó", () => {
    writeCookieConsent("accepted");
    window.history.replaceState(
      null,
      "",
      "/?utm_source=ads&utm_medium=cpc&utm_campaign=promo&utm_content=a&utm_term=b",
    );
    captureInitialCampaign();
    window.history.replaceState(null, "", "/");

    document.body.innerHTML = `
      <section id="comercial">
        <a id="promo" href="https://app.test/registro/promocion?promotionCode=ARGENTINA_LAUNCH_2027">Registrar</a>
      </section>
    `;
    const anchor = document.getElementById("promo") as HTMLAnchorElement;
    decoratePromotionRegistrationAnchor(anchor);
    const url = new URL(anchor.href);
    assert.equal(url.searchParams.get("promotionCode"), "ARGENTINA_LAUNCH_2027");
    assert.equal(url.searchParams.get("utm_source"), "ads");
    assert.equal(url.searchParams.get("cta_origin"), "commercial_plan");
    assert.equal(url.searchParams.get("signup_landing_path"), "/");
  });

  it("transfiere atribución sin elección previa de consentimiento", () => {
    window.history.replaceState(null, "", "/?utm_source=ads&utm_medium=cpc&utm_campaign=promo");
    captureInitialCampaign();
    document.body.innerHTML = `<a id="promo" href="https://app.test/registro/promocion">Promo</a>`;
    const anchor = document.getElementById("promo") as HTMLAnchorElement;
    decoratePromotionRegistrationAnchor(anchor);
    const url = new URL(anchor.href);
    assert.equal(url.searchParams.get("utm_source"), "ads");
    assert.equal(url.searchParams.get(ATTRIBUTION_SUPPRESSED_PARAM), null);
    assert.equal(anchor.dataset.dopPromotionAttribution, "decorated");
  });

  for (const { path, origin } of [
    {
      path: "/casos-de-uso/gestion-de-empresas-de-seguridad-privada/",
      origin: "security_hero",
    },
    {
      path: "/casos-de-uso/gestion-de-servicios-de-mantenimiento",
      origin: "facility_hero",
    },
  ]) {
    it(`resuelve ${origin} en bloques editoriales montados después`, () => {
      writeCookieConsent("accepted");
      window.history.replaceState(null, "", path);
      document.body.className = "editorial";
      document.body.innerHTML = `
        <header class="hero"></header>
        <div id="editorial-launch-offer-root"></div>
      `;
      const root = document.getElementById("editorial-launch-offer-root")!;
      const anchor = document.createElement("a");
      anchor.href = "https://app.test/registro/promocion?promotionCode=ARGENTINA_LAUNCH_2027";
      anchor.textContent = "Promo";
      root.append(anchor);
      decoratePromotionRegistrationAnchor(anchor);
      assert.equal(new URL(anchor.href).searchParams.get("cta_origin"), origin);
    });
  }

  it("prioriza data-cta-origin válido y usa fallback con valor desconocido", () => {
    writeCookieConsent("accepted");
    window.history.replaceState(null, "", "/software-empresas-limpieza/");
    document.body.innerHTML = `
      <section aria-labelledby="cleaning-hero-title">
        <a id="promo" data-cta-origin="cleaning_hero" href="https://app.test/registro/promocion">Promo</a>
      </section>
    `;
    const anchor = document.getElementById("promo") as HTMLAnchorElement;
    decoratePromotionRegistrationAnchor(anchor);
    assert.equal(new URL(anchor.href).searchParams.get("cta_origin"), "cleaning_hero");

    anchor.setAttribute("data-cta-origin", "desconocido");
    decoratePromotionRegistrationAnchor(anchor);
    assert.equal(new URL(anchor.href).searchParams.get("cta_origin"), "cleaning_hero");
  });

  it("respeta el rechazo aunque localStorage esté bloqueado", () => {
    localStorage.setItem("dop_cookie_consent", "accepted");
    const getItem = localStorage.getItem.bind(localStorage);
    localStorage.getItem = () => {
      throw new Error("blocked");
    };
    try {
      window.history.replaceState(null, "", "/?utm_source=ads");
      captureInitialCampaign();
      document.body.innerHTML = `<a id="promo" href="https://app.test/registro/promocion?utm_source=ads">Promo</a>`;
      applyMeasurementChoice("rejected");
      decoratePromotionRegistrationAnchor(document.getElementById("promo") as HTMLAnchorElement);
      const url = new URL((document.getElementById("promo") as HTMLAnchorElement).href);
      assert.equal(url.searchParams.get(ATTRIBUTION_SUPPRESSED_PARAM), "1");
      assert.equal(url.searchParams.get("utm_source"), null);
    } finally {
      localStorage.getItem = getItem;
    }
  });

  it("marca enlaces sin atribución cuando el visitante rechazó medición", () => {
    writeCookieConsent("rejected");
    window.history.replaceState(
      null,
      "",
      "/?utm_source=ads&utm_medium=cpc&utm_campaign=promo",
    );
    captureInitialCampaign();
    document.body.innerHTML = `<a id="promo" href="https://app.test/registro/promocion?utm_source=ads">Promo</a>`;
    const anchor = document.getElementById("promo") as HTMLAnchorElement;
    decoratePromotionRegistrationAnchor(anchor);
    const url = new URL(anchor.href);
    assert.equal(url.searchParams.get(ATTRIBUTION_SUPPRESSED_PARAM), "1");
    assert.equal(url.searchParams.get("utm_source"), null);
  });

  it("conserva la primera ruta pública al navegar dentro del sitio", () => {
    writeCookieConsent("accepted");
    window.history.replaceState(null, "", "/software-empresas-limpieza/");
    capturePromotionEntryContextIfNeeded();
    window.history.replaceState(null, "", "/preguntas-frecuentes/");
    capturePromotionEntryContextIfNeeded();
    document.body.innerHTML = `<a id="promo" href="https://app.test/registro/promocion">Promo</a>`;
    decoratePromotionRegistrationAnchor(document.getElementById("promo") as HTMLAnchorElement);
    assert.equal(
      new URL((document.getElementById("promo") as HTMLAnchorElement).href).searchParams.get(
        "signup_landing_path",
      ),
      "/software-empresas-limpieza",
    );
  });

  it("actualiza enlaces tras rechazar medición", () => {
    writeCookieConsent("accepted");
    window.history.replaceState(null, "", "/?utm_source=ads");
    captureInitialCampaign();
    document.body.innerHTML = `<a id="promo" href="https://app.test/registro/promocion">Promo</a>`;
    decoratePromotionRegistrationAnchor(document.getElementById("promo") as HTMLAnchorElement);
    writeCookieConsent("rejected");
    applyMeasurementChoice("rejected");
    const anchor = document.getElementById("promo") as HTMLAnchorElement;
    const url = new URL(anchor.href);
    assert.equal(url.searchParams.get(ATTRIBUTION_SUPPRESSED_PARAM), "1");
    assert.equal(url.searchParams.get("utm_source"), null);
  });

  it("registra listeners delegados idempotentes y decora enlaces dinámicos", () => {
    writeCookieConsent("accepted");
    registerPromotionLinkAttribution();
    registerPromotionLinkAttribution();
    const anchor = document.createElement("a");
    anchor.href = "https://app.test/registro/promocion?promotionCode=ARGENTINA_LAUNCH_2027";
    document.body.append(anchor);
    redrawPromotionRegistrationLinks();
    decoratePromotionRegistrationAnchor(anchor);
    assert.equal(anchor.dataset.dopPromotionAttribution, "decorated");
    assert.equal(
      new URL(anchor.href).searchParams.get("promotionCode"),
      "ARGENTINA_LAUNCH_2027",
    );
  });

  it("cookie-consent-controller registra la atribución de promo al iniciar", async () => {
    const source = await import("node:fs/promises").then((fs) =>
      fs.readFile(new URL("./cookie-consent-controller.ts", import.meta.url), "utf8"),
    );
    assert.match(source, /registerPromotionLinkAttribution\(\)/);
  });
});