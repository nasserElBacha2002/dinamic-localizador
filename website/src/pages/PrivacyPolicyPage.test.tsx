import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import React from "react";
import { cleanup } from "@testing-library/react";
import {
  DEMO_FORM_PRIVACY_NOTICE,
  PRIVACY_COMMERCIAL_DATA_GUARANTEE,
  PRIVACY_POLICY,
  PRIVACY_POLICY_SEO,
} from "../content/privacy-policy-content";
import { renderPage } from "../test/render-page";
import { PrivacyPolicyPage } from "./PrivacyPolicyPage";

describe("PrivacyPolicyPage", () => {
  afterEach(() => {
    cleanup();
  });

  it("muestra el texto de la política y el enlace del footer", () => {
    const { getAllByRole, getByRole } = renderPage(<PrivacyPolicyPage />);
    const h1 = getAllByRole("heading", { level: 1 });
    assert.equal(h1.length, 1);
    assert.equal(h1[0].textContent, PRIVACY_POLICY.heading);
    assert.ok(getByRole("heading", { level: 2, name: "1. Responsable" }));
    assert.ok(getByRole("heading", { level: 2, name: "9. Cambios" }));

    for (const section of PRIVACY_POLICY.sections) {
      assert.equal(document.body.textContent?.includes(section.body), true);
    }
    assert.ok(document.body.textContent?.includes("LinkedIn"));
    assert.equal(document.body.textContent?.includes("Última actualización: 14 de diciembre de 2026"), true);
    assert.equal(document.body.textContent?.includes("app.dinamicoperations.com"), true);
    assert.equal(document.body.textContent?.includes("alta exitosa de la prueba gratuita"), true);
    assert.equal(document.body.textContent?.includes("no carga la etiqueta de Google Ads"), true);
    assert.equal(
      document.body.textContent?.includes(
        "También usamos datos de navegación para saber cuántas personas visitan el sitio, desde qué búsquedas o anuncios llegan y cuántas solicitan una demo.",
      ),
      true,
    );
    assert.equal(document.body.textContent?.includes("6. Cookies y medición"), true);
    assert.equal(document.body.textContent?.includes("Google LLC (EE. UU.)"), true);
    assert.equal(document.body.textContent?.includes("El sitio no usa cookies"), false);
    assert.equal(document.body.textContent?.includes("modo de consentimiento de Google"), true);
    assert.equal(document.body.textContent?.includes("avisos sin cookies publicitarias"), true);
    assert.match(document.body.textContent ?? "", /Google Analytics 4 por defecto/);
    assert.match(document.body.textContent ?? "", /Si rechazás o revocás, denegamos también las cookies de analítica/);
    const providers = PRIVACY_POLICY.sections.find((section) => section.title === "5. Proveedores");
    const cookies = PRIVACY_POLICY.sections.find((section) => section.title === "6. Cookies y medición");
    assert.equal(providers?.body.includes("LinkedIn Corporation"), true);
    assert.equal(cookies?.body.includes("Insight Tag de LinkedIn"), true);
    assert.ok(document.body.textContent?.includes(PRIVACY_COMMERCIAL_DATA_GUARANTEE));
    assert.ok(document.body.textContent?.includes("nombre, apellido y email laboral"));
    assert.match(document.body.textContent ?? "", /Solo accede Nasser El Bacha/);

    const privacyLinks = getAllByRole("link", { name: "Política de privacidad" });
    assert.ok(privacyLinks.some((link) => link.getAttribute("href") === PRIVACY_POLICY_SEO.pathname));
    assert.equal(document.body.textContent?.includes(DEMO_FORM_PRIVACY_NOTICE), false);
  });

  it("deja title y canonical indexables", () => {
    renderPage(<PrivacyPolicyPage />);
    assert.equal(document.title, PRIVACY_POLICY_SEO.title);
    assert.equal(document.querySelector('link[rel="canonical"]')?.getAttribute("href"), PRIVACY_POLICY_SEO.canonicalUrl);
    assert.equal(document.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "", "");
  });
});
