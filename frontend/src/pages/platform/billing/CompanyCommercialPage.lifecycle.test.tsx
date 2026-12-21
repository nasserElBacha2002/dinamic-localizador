import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import React, { useState } from "react";
import { companyCommercialResourceId } from "./company-commercial-bound-mutation";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const platformUser = {
  id: "user-commercial-1",
  email: "admin@example.com",
  name: "Platform Admin",
  role: "ADMIN" as const,
  isPlatformAdmin: true,
};

const companyId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingCompanyCommercial.ts")).href, {
  namedExports: {
    useCompanyCommercialContracts: () => ({
      data: {
        companyId,
        billingPolicy: {
          companyId,
          isExempt: false,
          exemptionReason: null,
          requiresPayment: true,
          enforceSeatLimit: true,
          allowCommercialSuspension: true,
        },
        currentSubscription: null,
        currentTerms: null,
        subscriptions: [],
        termsHistory: [],
        catalogComparison: null,
        isCustomPlan: false,
      },
      isPending: false,
      isError: false,
    }),
    useCompanyCommercialPolicy: () => ({ data: null, isPending: false, isError: false }),
    useCompanyCommercialBenefits: () => ({
      data: { active: [], future: [], ended: [], withoutAgreedSuccessor: [] },
      isPending: false,
      isError: false,
    }),
    useCreateNegotiatedAgreement: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useModifyContractualTerms: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useRegisterCommercialBenefit: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useExtendCompanyTrial: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useConvertCompanyTrial: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useGrantPermanentExemption: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useGrantTemporaryExemption: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useExtendTemporaryExemption: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useRevokeTemporaryExemption: () => ({ isPending: false, mutateAsync: async () => ({}) }),
    useRevokePermanentExemption: () => ({ isPending: false, mutateAsync: async () => ({}) }),
  },
});

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingCommercialCatalog.ts")).href, {
  namedExports: {
    useCommercialCatalog: () => ({ data: [], isPending: false, isError: false }),
  },
});

mock.module(pathToFileURL(path.join(srcRoot, "api/billing-financial-admin.api.ts")).href, {
  namedExports: {
    listFinancialObligations: async () => ({ items: [], total: 0 }),
    listCompanyFinancialObligations: async () => ({ items: [], total: 0 }),
    getCompanyFinancialSummary: async () => ({ entries: [] }),
    getFinancialObligationDetail: async () => {
      throw new Error("not used");
    },
    registerFinancialPayment: async () => ({ idempotentReplay: false }),
    registerFinancialReversal: async () => ({ idempotentReplay: false }),
    getCompanyFinancialSuspensions: async () => ({ items: [] }),
  },
});

afterEach(async () => {
  const { resetCompanyCommercialMutationIntentsForTests } = await import(
    "./use-company-commercial-mutation-intent"
  );
  resetCompanyCommercialMutationIntentsForTests();
  cleanup();
});

describe("CompanyCommercialPage lifecycle", () => {
  it("remounts with shared uncertain commercial intent for the same company", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CompanyCommercialPage } = await import("./CompanyCommercialPage");
    const store = await import("./billing-company-commercial-mutation-intent-store");
    const shared = store.resolveSharedCompanyCommercialMutationIntent(platformUser.id);
    shared.begin({
      operation: "CREATE_NEGOTIATED_AGREEMENT",
      resourceId: companyCommercialResourceId(companyId),
      payload: {
        billingPlanId: null,
        billingPlanTierId: null,
        billingPlanPriceId: null,
        agreedAmount: "50.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 5,
        effectiveFrom: "2027-02-01T03:00:00.000Z",
        commercialReference: null,
      },
    });
    shared.markUncertain();

    function Harness() {
      const [mounted, setMounted] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setMounted((value) => !value)}>
            toggle-mount
          </button>
          {mounted ? (
            <CompanyCommercialPage
              embedded
              initialCompanyId={companyId}
              onCompanyIdChange={() => undefined}
              showFinancialTab={false}
              showPageHeader={false}
            />
          ) : null}
        </>
      );
    }

    const view = renderPage(<Harness />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
    });

    await waitFor(() =>
      assert.ok(view.getByText(/Solicitud comercial sin resultado confirmado/i)),
    );

    fireEvent.click(view.getByText("toggle-mount"));
    await waitFor(() =>
      assert.equal(view.queryByText(/Solicitud comercial sin resultado confirmado/i), null),
    );

    fireEvent.click(view.getByText("toggle-mount"));
    await waitFor(() =>
      assert.ok(view.getByText(/Solicitud comercial sin resultado confirmado/i)),
    );

    clearActiveTestQueryClients();
  });
});