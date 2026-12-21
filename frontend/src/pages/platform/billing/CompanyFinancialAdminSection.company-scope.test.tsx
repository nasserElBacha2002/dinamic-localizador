import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import React, { useState } from "react";
import type { BillingFinancialObligationListItem } from "../../../types/billing-financial-admin";
import { financialPaymentResourceId } from "./company-financial-bound-mutation";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const platformUser = {
  id: "user-scope-1",
  email: "admin@example.com",
  name: "Platform Admin",
  role: "ADMIN" as const,
  isPlatformAdmin: true,
};

const companyA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const companyB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function buildRow(companyId: string, companyName: string): BillingFinancialObligationListItem {
  return {
    companyId,
    companyName,
    obligation: {
      id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
      companyId,
      billingSubscriptionId: "dddddddd-dddd-dddd-dddd-dddddddddddd",
      billingSubscriptionTermId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
      contractPeriodStart: "2027-01-01T00:00:00.000Z",
      contractPeriodEnd: "2027-02-01T00:00:00.000Z",
      snapshotAgreedAmount: "100.000000",
      snapshotCurrency: "USD",
      dueAt: "2027-01-15T00:00:00.000Z",
      createdByUserId: null,
      createdAt: "2027-01-01T00:00:00.000Z",
    },
    originalAmount: "100.000000",
    netPaidAmount: "0",
    pendingBalance: "100.000000",
    currency: "USD",
    dueAt: "2027-01-15T00:00:00.000Z",
    status: "PENDING",
    isOverdue: false,
  };
}

const rowA = buildRow(companyA, "Empresa A");

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingFinancialAdmin.ts")).href, {
  namedExports: {
    useFinancialObligations: (_query: { companyId?: string }) => ({
      data: {
        items: _query.companyId === companyB ? [] : [rowA],
        total: _query.companyId === companyB ? 0 : 1,
      },
      isPending: false,
      isError: false,
    }),
    useCompanyFinancialObligations: (companyId: string | null) => ({
      data: {
        items: companyId === companyA ? [rowA] : [],
        total: companyId === companyA ? 1 : 0,
      },
      isPending: false,
      isError: false,
    }),
    useCompanyFinancialSummary: () => ({
      data: null,
      isPending: false,
      isError: false,
    }),
    useFinancialObligationDetail: () => ({
      data: null,
      isPending: false,
      isError: false,
    }),
    useRegisterFinancialPayment: () => ({
      isPending: false,
      mutateAsync: async () => ({ idempotentReplay: false }),
    }),
    useRegisterFinancialReversal: () => ({
      isPending: false,
      mutateAsync: async () => ({ idempotentReplay: false }),
    }),
  },
});

afterEach(async () => {
  const { resetSharedFinancialMutationIntentsForTests } = await import(
    "./billing-financial-mutation-intent-store"
  );
  resetSharedFinancialMutationIntentsForTests();
  cleanup();
});

describe("CompanyFinancialAdminSection company scope", () => {
  it("clears financial detail when company scope changes and recovers uncertain state for the original company", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CompanyFinancialAdminSection } = await import("./CompanyFinancialAdminSection");
    const store = await import("./billing-financial-mutation-intent-store");
    const shared = store.resolveSharedFinancialMutationIntent(platformUser.id, "payment");
    shared.begin({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(companyA, rowA.obligation.id),
      payload: {
        amount: "10.000000",
        currency: "USD",
        effectiveAtUtc: "2027-01-10T17:30:00.000Z",
        bankTransferReference: null,
        notes: null,
      },
    });
    shared.markUncertain();

    function Harness() {
      const [companyId, setCompanyId] = useState<string | null>(companyA);
      return (
        <>
          <button type="button" onClick={() => setCompanyId(companyB)}>
            switch-to-b
          </button>
          <button type="button" onClick={() => setCompanyId(companyA)}>
            switch-to-a
          </button>
          <CompanyFinancialAdminSection
            companyId={companyId}
            showCompanyColumn={!companyId}
            onCompanyFilterChange={setCompanyId}
          />
        </>
      );
    }

    const view = renderPage(<Harness />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
    });

    await waitFor(() => assert.ok(view.getByText(/resultado incierto/i)));

    fireEvent.click(view.getByRole("button", { name: "Detalle" }));
    await waitFor(() => assert.ok(view.getByText("Detalle financiero")));

    fireEvent.click(view.getByText("switch-to-b"));
    await waitFor(() => assert.equal(view.queryByText("Detalle financiero"), null));
    await waitFor(() => assert.equal(view.queryByText(/resultado incierto/i), null));

    fireEvent.click(view.getByText("switch-to-a"));
    await waitFor(() => assert.ok(view.getByText(/resultado incierto/i)));
    assert.equal(shared.outcome, "uncertain");

    clearActiveTestQueryClients();
  });
});