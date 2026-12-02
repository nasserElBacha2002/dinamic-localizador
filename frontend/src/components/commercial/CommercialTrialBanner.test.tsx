import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import { installLayoutPolyfills } from "../../test/layout-polyfills";
import { CommercialTrialBanner } from "./CommercialTrialBanner";

installLayoutPolyfills();

let renderPage: typeof import("../../test/render-page").renderPage;

before(async () => {
  ({ renderPage } = await import("../../test/render-page"));
});

afterEach(() => {
  cleanup();
});

describe("CommercialTrialBanner", () => {
  it("muestra días restantes en prueba activa", () => {
    const view = renderPage(
      <CommercialTrialBanner
        workspace={{
          companyId: "c1",
          billingPolicy: {
            companyId: "c1",
            isExempt: false,
            exemptionReason: null,
            requiresPayment: false,
            enforceSeatLimit: true,
            allowCommercialSuspension: false,
            commercialModality: "TRIAL",
            trialEndsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
          },
          trialDaysRemaining: 3,
          seatMax: 10,
          seatsUsed: 2,
        }}
        policy={null}
      />,
    );
    assert.ok(view.getByTestId("commercial-trial-banner"));
    assert.match(view.getByText(/Quedan 3 días/).textContent ?? "", /3/);
  });

  it("muestra aviso de solo lectura al vencer", () => {
    const view = renderPage(
      <CommercialTrialBanner
        workspace={null}
        policy={{
          companyId: "c1",
          isExempt: false,
          exemptionReason: null,
          requiresPayment: true,
          enforceSeatLimit: true,
          allowCommercialSuspension: true,
          commercialModality: "TRIAL_EXPIRED_READ_ONLY",
          operationalRestriction: "TRIAL_EXPIRED_READ_ONLY",
        }}
      />,
    );
    assert.ok(view.getByText(/solo lectura/i));
  });
});