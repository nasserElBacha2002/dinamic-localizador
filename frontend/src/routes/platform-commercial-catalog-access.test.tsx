import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import {
  BILLING_COMMERCIAL_CATALOG_API_EXPORTS,
  mockApiModule,
} from "../test/mock-api-module";
import { setRuntimeCompanyId } from "../api/company-path";
import { installLayoutPolyfills } from "../test/layout-polyfills";

setRuntimeCompanyId("co-1");
installLayoutPolyfills();

const catalogCalls: unknown[] = [];

mockApiModule(
  "api/billing-commercial-catalog.api",
  {
    getCommercialCatalog: async () => {
      catalogCalls.push("list");
      return [];
    },
  },
  BILLING_COMMERCIAL_CATALOG_API_EXPORTS,
);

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
let CommercialCatalogPage: React.ComponentType;

before(async () => {
  ({ renderPage, clearActiveTestQueryClients } = await import("../test/render-page"));
  ({ FeatureRouteGuard } = await import("../components/company/FeatureRouteGuard"));
  ({ CommercialCatalogPage } = await import("../pages/platform/billing/CommercialCatalogPage"));
});

afterEach(() => {
  cleanup();
  clearActiveTestQueryClients();
  catalogCalls.length = 0;
});

function CatalogRoute() {
  return (
    <Routes>
      <Route
        path="/platform/billing/catalog"
        element={
          <FeatureRouteGuard requirePlatformAdmin>
            <CommercialCatalogPage />
          </FeatureRouteGuard>
        }
      />
    </Routes>
  );
}

describe("platform commercial catalog access", () => {
  it("wires route behind FeatureRouteGuard in AppRoutes", () => {
    const routesFile = readFileSync(join(process.cwd(), "src/routes/AppRoutes.tsx"), "utf8");
    assert.match(routesFile, /path="\/platform\/billing\/catalog"/);
    assert.match(routesFile, /LegacyCommercialCatalogRedirect/);
    assert.match(routesFile, /path="\/platform\/commercial"/);
    assert.match(routesFile, /requirePlatformAdmin/);
  });

  it("blocks non-platform admin", async () => {
    const view = renderPage(<CatalogRoute />, {
      route: "/platform/billing/catalog",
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
    assert.equal(catalogCalls.length, 0);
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
    assert.equal(
      getAdminNavItems({
        modules: [],
        permissions: ["company:settings:update"],
        isPlatformAdmin: false,
        modulesLoading: false,
      }).some((item) => item.path === "/platform/commercial"),
      false,
    );
  });

  it("loads catalog for platform superadmin", async () => {
    const view = renderPage(<CatalogRoute />, {
      route: "/platform/billing/catalog",
      auth: {
        user: {
          id: "super-1",
          email: "super@example.com",
          name: "Super",
          role: "ADMIN",
          isPlatformAdmin: true,
        },
      },
    });

    await waitFor(() => assert.ok(view.getByText("Catálogo comercial")));
    await waitFor(() => assert.ok(catalogCalls.length >= 1));
    assert.ok(view.getByText(/no modifican las condiciones de contratos existentes/i));
  });
});