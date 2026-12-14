import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router";
import { CommercialFinancialSuspensionBanner } from "./CommercialFinancialSuspensionBanner";

const renderPage = (ui: React.ReactNode) =>
  renderToStaticMarkup(
    <MantineProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </MantineProvider>,
  );

describe("CommercialFinancialSuspensionBanner", () => {
  it("renders nothing without active suspension", () => {
    const view = renderPage(<CommercialFinancialSuspensionBanner workspace={null} canViewAmounts />);
    assert.equal(view.includes("commercial-financial-suspension-banner"), false);
  });

  it("renders banner for suspended workspace", () => {
    const view = renderPage(
      <CommercialFinancialSuspensionBanner
        canViewAmounts
        workspace={{
          companyId: "22222222-2222-2222-2222-222222222222",
          billingPolicy: {
            companyId: "22222222-2222-2222-2222-222222222222",
            isExempt: false,
            exemptionReason: null,
            requiresPayment: true,
            enforceSeatLimit: true,
            allowCommercialSuspension: false,
            operationalRestriction: "FINANCIAL_PAYMENT_SUSPENDED",
            financialSuspensionActive: true,
            financialSuspensionStartedAt: "2030-02-01T00:00:00.000Z",
          },
          financialSuspensionPublic: { active: true, startedAt: "2030-02-01T00:00:00.000Z" },
          financialSuspensionView: {
            active: true,
            startedAt: "2030-02-01T00:00:00.000Z",
            operationalAccessRestricted: true,
            otherRestrictionsRemain: false,
            causalDebtByCurrency: [{ currency: "USD", pendingBalance: "50.000000", obligationCount: 1 }],
            causalObligations: [
              {
                obligationId: "11111111-1111-1111-1111-111111111111",
                pendingBalance: "50.000000",
                currency: "USD",
                dueAt: "2030-01-20T00:00:00.000Z",
              },
            ],
            historicalEpisodeObligations: [],
          },
        }}
      />,
    );
    assert.match(view, /Servicio suspendido por mora/);
    assert.match(view, /Deuda causal vigente \(USD\)/);
    assert.match(view, /50\.000000/);
  });
});