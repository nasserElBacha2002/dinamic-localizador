import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import { installLayoutPolyfills } from "../../test/layout-polyfills";

installLayoutPolyfills();

let renderPage: typeof import("../../test/render-page").renderPage;

before(async () => {
  ({ renderPage } = await import("../../test/render-page"));
});

afterEach(() => {
  cleanup();
});

describe("TrialCompanyRegistrationPage", () => {
  it("muestra título de prueba gratuita", async () => {
    const { TrialCompanyRegistrationPage } = await import("./TrialCompanyRegistrationPage");
    const view = renderPage(<TrialCompanyRegistrationPage />);
    assert.ok(view.getByRole("heading", { name: /Prueba gratuita/i }));
  });
});