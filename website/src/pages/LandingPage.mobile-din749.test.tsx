import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import { installLayoutPolyfills } from "../test/layout-polyfills";

installLayoutPolyfills();

import assert from "node:assert/strict";
import { afterEach, before, it } from "node:test";
import React from "react";
import { installMobileMatchMedia } from "../test/match-media-mobile";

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

it("reduce CTAs demo intermedios y muestra captura fija del tablero en el hero", async (t) => {
  const env = globalThis as { __VITE_API_URL__?: string };
  env.__VITE_API_URL__ = "http://api.test.local/api";
  t.after(() => {
    delete env.__VITE_API_URL__;
  });
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/trial-registration")) {
      return Response.json({ data: { enabled: true, available: true } });
    }
    if (url.endsWith("/catalog")) {
      return Response.json({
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
    }
    return Response.json({ data: {} });
  });

  const restoreMatchMedia = installMobileMatchMedia();
  cleanup();
  try {
    const { container, getByTestId, queryByTestId, findAllByTestId } = renderPage(<LandingPage />);
    assert.ok(getByTestId("hero-mobile-dashboard-still"));
    assert.equal(container.querySelector(".chaosRoadmapHero"), null);
    assert.equal(queryByTestId("cta-post-video"), null);
    assert.equal(queryByTestId("cta-post-situations"), null);

    await findAllByTestId("public-plan-card");

    const { listLandingMobileDemoNavLinks } = await import("./landing-mobile-demo-cta");
    const demoNavLinks = listLandingMobileDemoNavLinks(container);
    assert.equal(demoNavLinks.length, 3, "hero, plan personalizado y footer (header aparte, p. ej. menú móvil)");
    assert.ok(
      demoNavLinks.some((link) => link.closest("section[aria-labelledby='hero-title']")),
    );
    assert.ok(demoNavLinks.some((link) => link.closest("[data-plan-kind='CUSTOM']")));
    assert.ok(demoNavLinks.some((link) => link.closest("footer")));

    const submit = container.querySelector('form#solicitar-demo-form button[type="submit"]');
    assert.ok(submit);
    assert.equal(submit.textContent?.trim(), "Solicitá una demo");
  } finally {
    restoreMatchMedia();
  }
});

it("con catálogo caído mantiene 3 CTAs demo vía fallback comercial y sin banda post-video", async (t) => {
  const env = globalThis as { __VITE_API_URL__?: string };
  env.__VITE_API_URL__ = "http://api.test.local/api";
  t.after(() => {
    delete env.__VITE_API_URL__;
  });
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/trial-registration")) {
      return Response.json({ data: { enabled: true, available: true } });
    }
    if (url.endsWith("/catalog")) {
      return new Response(null, { status: 503, statusText: "Unavailable" });
    }
    return Response.json({ data: {} });
  });

  const restoreMatchMedia = installMobileMatchMedia();
  cleanup();
  try {
    const { container, getByTestId, queryByTestId, findByTestId } = renderPage(<LandingPage />);
    await findByTestId("public-plans-unavailable");
    assert.ok(getByTestId("commercial-catalog-demo-fallback"));
    assert.equal(queryByTestId("cta-post-video"), null);
    const { listLandingMobileDemoNavLinks } = await import("./landing-mobile-demo-cta");
    assert.equal(listLandingMobileDemoNavLinks(container).length, 3);
  } finally {
    restoreMatchMedia();
  }
});