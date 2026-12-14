import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import { installLayoutPolyfills } from "../../test/layout-polyfills";
import { CommercialFinancialDebtBanner } from "./CommercialFinancialDebtBanner";

installLayoutPolyfills();

let renderPage: typeof import("../../test/render-page").renderPage;

before(async () => {
  ({ renderPage } = await import("../../test/render-page"));
});

afterEach(() => {
  cleanup();
});

describe("CommercialFinancialDebtBanner", () => {
  it("renders nothing without alert", () => {
    const view = renderPage(<CommercialFinancialDebtBanner workspace={null} />);
    assert.equal(view.queryByTestId("commercial-financial-debt-banner"), null);
  });

  it("shows overdue debt with portal link", () => {
    const view = renderPage(
      <CommercialFinancialDebtBanner
        workspace={{
          companyId: "c1",
          billingPolicy: {
            companyId: "c1",
            isExempt: false,
            exemptionReason: null,
            requiresPayment: true,
            enforceSeatLimit: false,
            allowCommercialSuspension: true,
          },
          financialDebtAlert: {
            obligationId: "o1",
            pendingBalance: "120.000000",
            currency: "USD",
            dueAt: "2030-01-08T12:00:00.000Z",
            status: "OVERDUE",
            isOverdue: true,
          },
        }}
      />,
    );
    assert.ok(view.getByTestId("commercial-financial-debt-banner"));
    assert.ok(view.getByTestId("commercial-financial-debt-portal-link"));
  });

  it("shows partial debt title", () => {
    const view = renderPage(
      <CommercialFinancialDebtBanner
        workspace={{
          companyId: "c1",
          billingPolicy: {
            companyId: "c1",
            isExempt: false,
            exemptionReason: null,
            requiresPayment: true,
            enforceSeatLimit: false,
            allowCommercialSuspension: true,
          },
          financialDebtAlert: {
            obligationId: "o1",
            pendingBalance: "40.000000",
            currency: "USD",
            dueAt: "2030-01-08T12:00:00.000Z",
            status: "PARTIAL",
            isOverdue: false,
          },
        }}
      />,
    );
    assert.ok(view.getByText(/Pago parcial pendiente/i));
  });
});