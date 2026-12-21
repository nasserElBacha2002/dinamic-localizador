import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import React, { useState } from "react";
import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import { CREATE_PLAN_BOUND_RESOURCE_ID } from "./catalog-bound-mutation";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const platformUser = {
  id: "user-catalog-1",
  email: "admin@example.com",
  name: "Platform Admin",
  role: "ADMIN" as const,
  isPlatformAdmin: true,
};

const planFixture: BillingPlanCatalogEntry = {
  id: "11111111-1111-1111-1111-111111111111",
  planCode: "PLAN-A",
  displayName: "Plan A",
  description: "Desc",
  planKind: "STANDARD",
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

let capturedAdminRequestKey: string | null = null;

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingCommercialCatalog.ts")).href, {
  namedExports: {
    useCommercialCatalog: () => ({
      data: [planFixture],
      isPending: false,
      isError: false,
    }),
    useCreateBillingPlan: () => ({
      isPending: false,
      mutateAsync: async (input: { adminRequestKey: string }) => {
        capturedAdminRequestKey = input.adminRequestKey;
        return {};
      },
    }),
    useUpdateBillingPlan: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useCreateBillingPlanTier: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useUpdateBillingPlanTier: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    usePublishBillingCatalogPrice: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useBillingTierPriceHistory: () => ({ data: [], isPending: false, isError: false }),
  },
});

afterEach(async () => {
  capturedAdminRequestKey = null;
  const { resetCommercialCatalogMutationIntentsForTests } = await import(
    "./use-commercial-catalog-mutation-intent"
  );
  resetCommercialCatalogMutationIntentsForTests();
  cleanup();
});

describe("CommercialCatalogPage lifecycle", () => {
  it("retries catalog mutation with the same admin key after unmount", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CommercialCatalogPage } = await import("./CommercialCatalogPage");
    const store = await import("./billing-commercial-catalog-mutation-intent-store");
    const shared = store.resolveSharedCommercialCatalogMutationIntent(platformUser.id);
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
    const persistedKey = shared.key;
    assert.ok(persistedKey);

    function Harness() {
      const [mounted, setMounted] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setMounted((value) => !value)}>
            toggle-mount
          </button>
          {mounted ? <CommercialCatalogPage embedded /> : null}
        </>
      );
    }

    const view = renderPage(<Harness />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
    });

    fireEvent.click(view.getByRole("button", { name: "Crear plan" }));
    await waitFor(() => view.getByRole("button", { name: "Reintentar solicitud" }));

    fireEvent.click(view.getByText("toggle-mount"));
    await waitFor(() => assert.equal(view.queryByRole("button", { name: "Reintentar solicitud" }), null));

    fireEvent.click(view.getByText("toggle-mount"));
    fireEvent.click(view.getByRole("button", { name: "Crear plan" }));
    await waitFor(() => view.getByRole("button", { name: "Reintentar solicitud" }));
    fireEvent.click(view.getByRole("button", { name: "Reintentar solicitud" }));

    await waitFor(() => assert.equal(capturedAdminRequestKey, persistedKey));

    clearActiveTestQueryClients();
  });
});