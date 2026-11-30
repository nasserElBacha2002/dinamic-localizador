import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, describe, it } from "node:test";
import React, { useState } from "react";
import type { BillingSubscriptionTerm } from "../../../types/billing-company-commercial";
import { ModifyContractualTermsDialog } from "./CompanyCommercialDialogs";
import { useCatalogMutationIntent } from "./use-catalog-mutation-intent";

const termFixture: BillingSubscriptionTerm = {
  id: "11111111-1111-1111-1111-111111111111",
  billingSubscriptionId: "22222222-2222-2222-2222-222222222222",
  agreedAmount: "100.000000",
  currency: "USD",
  billingPeriod: "MONTHLY",
  priceKind: "REGULAR",
  seatMin: 1,
  seatMax: 10,
  billingPlanId: null,
  billingPlanTierId: null,
  billingPlanPriceId: null,
  effectiveFrom: "2027-01-01T03:00:00.000Z",
  effectiveTo: null,
  cancelledAt: null,
  commercialReference: null,
  commercialBenefitKind: null,
  commercialBenefitBaseAmount: null,
  commercialBenefitDiscountPercent: null,
  commercialBenefitDiscountAmount: null,
  commercialBenefitReason: null,
  createdByUserId: null,
  adminRequestKey: null,
  adminRequestIdempotencyDigest: null,
  createdAt: "2027-01-01T03:00:00.000Z",
};

function RevisionDialogHarness({
  errorMessage,
  currentTerms,
}: {
  errorMessage: string | null;
  currentTerms: BillingSubscriptionTerm;
}) {
  const [rerenderToken, setRerenderToken] = useState(0);
  const intent = useCatalogMutationIntent();
  return (
    <>
      <button type="button" onClick={() => setRerenderToken((value) => value + 1)}>
        bump-{rerenderToken}
      </button>
      <ModifyContractualTermsDialog
        open
        loading={false}
        errorMessage={errorMessage}
        onClearError={() => undefined}
        onClose={() => undefined}
        intent={intent}
        companyId="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        currentTerms={currentTerms}
        subscriptionId={currentTerms.billingSubscriptionId}
        onSubmit={async () => undefined}
      />
    </>
  );
}

afterEach(() => {
  cleanup();
});

describe("CompanyCommercialDialogs lifecycle", () => {
  it("keeps server error and form values when parent rerenders", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const view = renderPage(<RevisionDialogHarness errorMessage="Error de red" currentTerms={termFixture} />);
    view.getByText("bump-0").click();
    assert.ok(view.getByText("Error de red"));
    assert.equal((view.getByRole("textbox", { name: /Importe acordado/i }) as HTMLInputElement).value, "100.000000");
    clearActiveTestQueryClients();
  });

  it("does not reset form when currentTerms changes while open", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const updatedTerms: BillingSubscriptionTerm = {
      ...termFixture,
      id: "33333333-3333-3333-3333-333333333333",
      agreedAmount: "999.000000",
    };
    const Harness = () => {
      const [terms, setTerms] = useState(termFixture);
      return (
        <>
          <button type="button" onClick={() => setTerms(updatedTerms)}>
            server-refresh
          </button>
          <RevisionDialogHarness errorMessage={null} currentTerms={terms} />
        </>
      );
    };
    const view = renderPage(<Harness />);
    view.getByText("server-refresh").click();
    await waitFor(() => assert.ok(view.getByTestId("terms-conflict-alert")));
    assert.equal((view.getByRole("textbox", { name: /Importe acordado/i }) as HTMLInputElement).value, "100.000000");
    clearActiveTestQueryClients();
  });
});