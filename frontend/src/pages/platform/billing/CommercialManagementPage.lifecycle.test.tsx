import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import type { BillingFinancialObligationListItem } from "../../../types/billing-financial-admin";
import { financialPaymentResourceId } from "./company-financial-bound-mutation";
import { CREATE_PLAN_BOUND_RESOURCE_ID } from "./catalog-bound-mutation";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const platformUser = {
  id: "user-mgmt-1",
  email: "admin@example.com",
  name: "Platform Admin",
  role: "ADMIN" as const,
  isPlatformAdmin: true,
};

const listRow: BillingFinancialObligationListItem = {
  companyId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  companyName: "Acme",
  obligation: {
    id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
    companyId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    billingSubscriptionId: "cccccccc-cccc-cccc-cccc-cccccccccccc",
    billingSubscriptionTermId: "dddddddd-dddd-dddd-dddd-dddddddddddd",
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

const catalogPlan = {
  id: "11111111-1111-1111-1111-111111111111",
  planCode: "PLAN-A",
  displayName: "Plan A",
  description: "Desc",
  planKind: "STANDARD" as const,
  sortOrder: 1,
  isActive: true,
  isPublicForNewSubscription: true,
  marketingBadge: null,
  marketingDrive: null,
  marketingDescription: null,
  marketingFeatures: [],
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
  tiers: [],
};

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingCommercialCatalog.ts")).href, {
  namedExports: {
    useCommercialCatalog: () => ({ data: [catalogPlan], isPending: false, isError: false }),
    useCreateBillingPlan: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useUpdateBillingPlan: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useCreateBillingPlanTier: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useUpdateBillingPlanTier: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    usePublishBillingCatalogPrice: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useBillingTierPriceHistory: () => ({ data: [], isPending: false, isError: false }),
  },
});

mock.module(pathToFileURL(path.join(srcRoot, "hooks/usePlatformCompanies.ts")).href, {
  namedExports: {
    usePlatformCompanies: () => ({
      data: [{ id: listRow.companyId, name: listRow.companyName }],
      isPending: false,
      isError: false,
    }),
  },
});

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingFinancialAdmin.ts")).href, {
  namedExports: {
    useFinancialObligations: () => ({
      data: { items: [listRow], total: 1 },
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

afterEach(async () => {
  const { resetSharedFinancialMutationIntentsForTests } = await import(
    "./billing-financial-mutation-intent-store"
  );
  resetSharedFinancialMutationIntentsForTests();
  cleanup();
});

describe("CommercialManagementPage lifecycle", () => {
  it("preserves financial uncertain state when switching tabs", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CommercialManagementPage } = await import("./CommercialManagementPage");
    const store = await import("./billing-financial-mutation-intent-store");
    const shared = store.resolveSharedFinancialMutationIntent(platformUser.id, "payment");
    shared.begin({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(listRow.companyId, listRow.obligation.id),
      payload: {
        amount: "10.000000",
        currency: "USD",
        effectiveAtUtc: "2027-01-10T17:30:00.000Z",
        bankTransferReference: null,
        notes: null,
      },
    });
    shared.markUncertain();

    const view = renderPage(<CommercialManagementPage />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
      route: "/platform/commercial?tab=finance",
    });

    await waitFor(() => assert.ok(view.getByText(/resultado incierto/i)));

    fireEvent.click(view.getByRole("tab", { name: "Resumen" }));
    await waitFor(() => assert.equal(view.queryByText(/resultado incierto/i), null));

    fireEvent.click(view.getByRole("tab", { name: "Finanzas" }));
    await waitFor(() => assert.ok(view.getByText(/resultado incierto/i)));

    clearActiveTestQueryClients();
  });

  it("preserves catalog uncertain state when switching tabs", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CommercialManagementPage } = await import("./CommercialManagementPage");
    const catalogStore = await import("./billing-commercial-catalog-mutation-intent-store");
    const shared = catalogStore.resolveSharedCommercialCatalogMutationIntent(platformUser.id);
    shared.begin({
      operation: "CREATE_PLAN",
      resourceId: CREATE_PLAN_BOUND_RESOURCE_ID,
      payload: {
        planCode: "NEW-PLAN",
        displayName: "Plan nuevo",
        description: null,
        planKind: "STANDARD",
        sortOrder: 2,
        isActive: true,
        isPublicForNewSubscription: true,
        marketingBadge: null,
        marketingDrive: null,
        marketingDescription: null,
        marketingFeatures: [],
      },
    });
    shared.markInFlight();
    shared.markUncertain();

    const view = renderPage(<CommercialManagementPage />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
      route: "/platform/commercial?tab=catalog",
    });

    fireEvent.click(view.getByRole("button", { name: "Crear plan" }));
    await waitFor(() => view.getByRole("button", { name: "Reintentar solicitud" }));

    fireEvent.click(view.getByRole("tab", { name: "Resumen" }));
    await waitFor(() => assert.equal(view.queryByRole("button", { name: "Reintentar solicitud" }), null));

    fireEvent.click(view.getByRole("tab", { name: "Catálogo comercial" }));
    fireEvent.click(view.getByRole("button", { name: "Crear plan" }));
    await waitFor(() => view.getByRole("button", { name: "Reintentar solicitud" }));
    assert.equal(shared.outcome, "uncertain");

    catalogStore.resetSharedCommercialCatalogMutationIntentsForTests();
    clearActiveTestQueryClients();
  });
});