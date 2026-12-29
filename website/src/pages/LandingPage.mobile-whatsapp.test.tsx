import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import { installLayoutPolyfills } from "../test/layout-polyfills";

installLayoutPolyfills();

import assert from "node:assert/strict";
import { afterEach, before, it } from "node:test";
import React from "react";
import { installMobileMatchMedia } from "../test/match-media-mobile";

let cleanup: typeof import("@testing-library/react").cleanup;
let waitFor: typeof import("@testing-library/react").waitFor;
let renderPage: typeof import("../test/render-page").renderPage;
let LandingPage: React.ComponentType;

before(async () => {
  ({ cleanup, waitFor } = await import("@testing-library/react"));
  ({ renderPage } = await import("../test/render-page"));
  ({ LandingPage } = await import("./LandingPage"));
});

afterEach(() => {
  cleanup();
});

it("en viewport mobile muestra WhatsApp compacto sin panel Operations debajo", async (t) => {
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
    const { getByTestId, getByRole, queryByTestId, findAllByTestId } = renderPage(<LandingPage />);
    await findAllByTestId("public-plan-card");
    assert.equal(getByTestId("whatsapp-section").getAttribute("data-mobile-layout"), "compact");
    assert.equal(queryByTestId("whatsapp-ops-compact"), null);
    assert.ok(getByTestId("whatsapp-phone"));
    await waitFor(
      () => {
        assert.ok(getByRole("button", { name: "Compartir ubicación" }));
      },
      { timeout: 5000 },
    );
  } finally {
    restoreMatchMedia();
  }
});