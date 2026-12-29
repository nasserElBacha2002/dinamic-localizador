import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import { installLayoutPolyfills } from "../test/layout-polyfills";

installLayoutPolyfills();

import assert from "node:assert/strict";
import { afterEach, before, it } from "node:test";
import React from "react";
import { installMobileMatchMedia } from "../test/match-media-mobile";
import {
  countVisibleLandingDemoNavLinks,
  listLandingMobileDemoNavLinks,
} from "../test/landing-mobile-demo-nav-links";

let cleanup: typeof import("@testing-library/react").cleanup;
let renderPage: typeof import("../test/render-page").renderPage;
let LandingPage: React.ComponentType;

before(async () => {
  ({ cleanup } = await import("@testing-library/react"));
  ({ renderPage } = await import("../test/render-page"));
  ({ LandingPage } = await import("./LandingPage"));
});

afterEach(() => {
  cleanup();
});

function mockCatalogFetch(
  t: { mock: { method: typeof import("node:test").mock.method } },
  catalogResponse: () => Response | Promise<Response>,
) {
  const env = globalThis as { __VITE_API_URL__?: string };
  env.__VITE_API_URL__ = "http://api.test.local/api";
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/trial-registration")) {
      return Response.json({ data: { enabled: true, available: true } });
    }
    if (url.endsWith("/catalog")) {
      return catalogResponse();
    }
    return Response.json({ data: {} });
  });
  return () => {
    delete env.__VITE_API_URL__;
  };
}

const customPlanCatalog = () =>
  Response.json({
    data: {
      plans: [{
        planId: "test-custom",
        planKind: "CUSTOM",
        displayName: "Plan a medida",
        marketingFeatures: [],
        tiers: [],
      }],
    },
  });

it("reduce CTAs demo intermedios y muestra captura fija del tablero en el hero", async (t) => {
  const restoreEnv = mockCatalogFetch(t, customPlanCatalog);
  t.after(restoreEnv);

  const restoreMatchMedia = installMobileMatchMedia();
  cleanup();
  try {
    const { container, getByTestId, queryByTestId, findAllByTestId, getByRole } = renderPage(<LandingPage />);
    assert.ok(getByTestId("hero-mobile-dashboard-still"));
    assert.equal(queryByTestId("chaos-roadmap") !== null, false);

    await findAllByTestId("public-plan-card");

    assert.equal(queryByTestId("cta-post-video") === null, true);
    assert.equal(queryByTestId("cta-post-situations") === null, true);

    const demoNavLinks = listLandingMobileDemoNavLinks(container);
    assert.equal(demoNavLinks.length, 3, "hero, plan personalizado y footer (header aparte, p. ej. menú móvil)");
    assert.equal(countVisibleLandingDemoNavLinks(container), 3);

    await getByRole("button", { name: "Menú de navegación" }).click();
    assert.equal(countVisibleLandingDemoNavLinks(container), 4);

    const submit = container.querySelector('form#solicitar-demo-form button[type="submit"]');
    assert.ok(submit);
    assert.equal(submit.textContent?.trim(), "Solicitá una demo");
  } finally {
    restoreMatchMedia();
  }
});

it("con catálogo caído mantiene 3 CTAs demo vía fallback comercial y sin banda post-video", async (t) => {
  const restoreEnv = mockCatalogFetch(t, () => new Response(null, { status: 503, statusText: "Unavailable" }));
  t.after(restoreEnv);

  const restoreMatchMedia = installMobileMatchMedia();
  cleanup();
  try {
    const { container, getByTestId, queryByTestId, findByTestId } = renderPage(<LandingPage />);
    await findByTestId("public-plans-unavailable");
    assert.ok(getByTestId("commercial-catalog-demo-fallback"));
    assert.equal(queryByTestId("cta-post-video") === null, true);
    assert.equal(listLandingMobileDemoNavLinks(container).length, 3);
    assert.equal(countVisibleLandingDemoNavLinks(container), 3);
  } finally {
    restoreMatchMedia();
  }
});

it("con catálogo vacío usa fallback y suprime post-video en móvil", async (t) => {
  const restoreEnv = mockCatalogFetch(t, () => Response.json({ data: { plans: [] } }));
  t.after(restoreEnv);

  const restoreMatchMedia = installMobileMatchMedia();
  cleanup();
  try {
    const { container, queryByTestId, findByTestId, getByTestId } = renderPage(<LandingPage />);
    await findByTestId("public-plans-empty");
    assert.ok(getByTestId("commercial-catalog-demo-fallback"));
    assert.equal(queryByTestId("cta-post-video") === null, true);
    assert.equal(listLandingMobileDemoNavLinks(container).length, 3);
  } finally {
    restoreMatchMedia();
  }
});

it("sin plan CUSTOM muestra banda post-video y mantiene 3 CTAs demo en main/footer", async (t) => {
  const restoreEnv = mockCatalogFetch(t, () =>
    Response.json({
      data: {
        plans: [{
          planId: "standard-only",
          planKind: "STANDARD",
          displayName: "Plan Lanzamiento",
          marketingFeatures: [],
          tiers: [],
        }],
      },
    }));
  t.after(restoreEnv);

  const restoreMatchMedia = installMobileMatchMedia();
  cleanup();
  try {
    const { container, queryByTestId, findAllByTestId } = renderPage(<LandingPage />);
    await findAllByTestId("public-plan-card");
    assert.equal(queryByTestId("cta-post-video") !== null, true);
    assert.equal(queryByTestId("cta-post-situations") === null, true);
    assert.equal(listLandingMobileDemoNavLinks(container).length, 3);
  } finally {
    restoreMatchMedia();
  }
});