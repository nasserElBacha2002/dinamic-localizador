import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import {
  BILLING_COMPANY_COMMERCIAL_API_EXPORTS,
  BILLING_COMMERCIAL_CATALOG_API_EXPORTS,
  mockApiModule,
} from "../test/mock-api-module";
import { setRuntimeCompanyId } from "../api/company-path";
import { installLayoutPolyfills } from "../test/layout-polyfills";

setRuntimeCompanyId("co-1");
installLayoutPolyfills();

const contractCalls: unknown[] = [];

mockApiModule(
  "api/billing-company-commercial.api",
  {
    getCompanyCommercialContracts: async () => {
      contractCalls.push("contracts");
      return {
        companyId: "co-1",
        billingPolicy: {
          companyId: "co-1",
          isExempt: false,
          exemptionReason: null,
          requiresPayment: true,
          enforceSeatLimit: false,
          allowCommercialSuspension: false,
        },
        subscriptions: [],
        currentSubscription: null,
        currentTerms: null,
        termsHistory: [],
        catalogComparison: null,
        isCustomPlan: false,
      };
    },
    listCompanyCommercialBenefits: async () => ({
      active: [],
      future: [],
      ended: [],
      withoutAgreedSuccessor: [],
      history: [],
    }),
  },
  BILLING_COMPANY_COMMERCIAL_API_EXPORTS,
);

mockApiModule(
  "api/billing-commercial-catalog.api",
  { getCommercialCatalog: async () => [] },
  BILLING_COMMERCIAL_CATALOG_API_EXPORTS,
);

mockApiModule("api/platform-companies.api", {
  getPlatformCompanyLookups: async () => [{ id: "co-1", name: "Empresa Demo", status: "ACTIVE" }],
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import { getAdminNavItems } from "../utils/company-modules";
import { Route, Routes } from "react-router";

let renderPage: typeof import("../test/render-page").renderPage;
let clearActiveTestQueryClients: typeof import("../test/render-page").clearActiveTestQueryClients;
let FeatureRouteGuard: typeof import("../components/company/FeatureRouteGuard").FeatureRouteGuard;
let CompanyCommercialPage: React.ComponentType;

before(async () => {
  ({ renderPage, clearActiveTestQueryClients } = await import("../test/render-page"));
  ({ FeatureRouteGuard } = await import("../components/company/FeatureRouteGuard"));
  ({ CompanyCommercialPage } = await import("../pages/platform/billing/CompanyCommercialPage"));
});

afterEach(() => {
  cleanup();
  clearActiveTestQueryClients();
  contractCalls.length = 0;
});

function CompanyCommercialRoute() {
  return (
    <Routes>
      <Route
        path="/platform/billing/companies"
        element={
          <FeatureRouteGuard requirePlatformAdmin>
            <CompanyCommercialPage />
          </FeatureRouteGuard>
        }
      />
    </Routes>
  );
}

describe("platform company commercial access", () => {
  it("wires route behind FeatureRouteGuard in AppRoutes", () => {
    const routesFile = readFileSync(join(process.cwd(), "src/routes/AppRoutes.tsx"), "utf8");
    assert.match(routesFile, /path="\/platform\/billing\/companies"/);
    assert.match(routesFile, /LegacyCompanyCommercialRedirect/);
    assert.match(routesFile, /CommercialManagementPage/);
  });

  it("blocks non-platform admin", async () => {
    const view = renderPage(<CompanyCommercialRoute />, {
      route: "/platform/billing/companies",
      auth: {
        user: {
          id: "admin-1",
          email: "admin@example.com",
          name: "Company Admin",
          role: "ADMIN",
          isPlatformAdmin: false,
        },
      },
    });

    await waitFor(() => assert.ok(view.getByText("Sin permisos")));
    assert.equal(contractCalls.length, 0);
  });

  it("exposes nav only for platform superadmin", () => {
    assert.equal(
      getAdminNavItems({
        modules: [],
        permissions: ["company:settings:update"],
        isPlatformAdmin: true,
        modulesLoading: false,
      }).some((item) => item.path === "/platform/commercial"),
      true,
    );
  });

  it("loads page shell for platform superadmin", async () => {
    const view = renderPage(<CompanyCommercialRoute />, {
      route: "/platform/billing/companies",
      auth: {
        user: {
          id: "super-1",
          email: "super@test.local",
          name: "Super",
          role: "ADMIN",
          isPlatformAdmin: true,
        },
      },
    });

    await waitFor(() => assert.ok(view.getByText("Suscripciones y contratos")));
    assert.ok(view.getByText(/solo cambian con revisiones explícitas/i));
  });
});