import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import React, { useState } from "react";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const platformUser = {
  id: "user-selector-1",
  email: "admin@example.com",
  name: "Platform Admin",
  role: "ADMIN" as const,
  isPlatformAdmin: true,
};

const companyOptions = [
  { value: "co-a", label: "Empresa A" },
  { value: "co-b", label: "Empresa B" },
];

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingFinancialAdmin.ts")).href, {
  namedExports: {
    useFinancialObligations: () => ({
      data: { items: [], total: 0 },
      isPending: false,
      isError: false,
    }),
    useCompanyFinancialObligations: () => ({
      data: { items: [], total: 0 },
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

afterEach(() => {
  cleanup();
});

describe("CompanyFinancialAdminSection company selector", () => {
  it("shows empresa filter when URL-scoped companyId is set and clears to global view", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CompanyFinancialAdminSection } = await import("./CompanyFinancialAdminSection");

    function Harness() {
      const [companyId, setCompanyId] = useState<string | null>("co-a");
      return (
        <>
          <button type="button" onClick={() => setCompanyId(null)}>
            clear-company-filter
          </button>
          <CompanyFinancialAdminSection
            companyId={companyId}
            showCompanyColumn={!companyId}
            companyFilterOptions={companyOptions}
            onCompanyFilterChange={setCompanyId}
          />
        </>
      );
    }

    const view = renderPage(<Harness />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
    });

    await waitFor(() => view.getByRole("combobox", { name: "Empresa" }));
    assert.ok(view.getByText("Obligaciones financieras"));

    fireEvent.click(view.getByText("clear-company-filter"));

    await waitFor(() => {
      const input = view.getByRole("combobox", { name: "Empresa" }) as HTMLInputElement;
      assert.equal(input.value, "");
    });

    clearActiveTestQueryClients();
  });

  it("hides empresa selector on fixed company detail finance", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CompanyFinancialAdminSection } = await import("./CompanyFinancialAdminSection");

    const view = renderPage(<CompanyFinancialAdminSection companyId="co-a" />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
    });

    await waitFor(() => assert.equal(view.queryByLabelText("Empresa"), null));

    clearActiveTestQueryClients();
  });
});