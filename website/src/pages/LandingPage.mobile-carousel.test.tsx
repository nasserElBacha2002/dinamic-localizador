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

it("en viewport mobile muestra carrusel de situaciones con controles", () => {
  const restoreMatchMedia = installMobileMatchMedia();
  cleanup();
  const { getByTestId, getByRole } = renderPage(<LandingPage />);
  assert.ok(getByTestId("situations-mobile-carousel"));
  assert.ok(getByRole("button", { name: "Siguiente" }));
  assert.equal(
    getByTestId("situations-mobile-carousel").querySelectorAll("article").length,
    4,
  );
  restoreMatchMedia();
});