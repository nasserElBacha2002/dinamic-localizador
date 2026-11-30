import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { afterEach, describe, it } from "node:test";
import React, { useState } from "react";
import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import { EditBillingPlanDialog } from "./CommercialCatalogDialogs";
import { useCatalogMutationIntent } from "./use-catalog-mutation-intent";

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

function EditPlanDialogHarness({ errorMessage }: { errorMessage: string | null }) {
  const [rerenderToken, setRerenderToken] = useState(0);
  const intent = useCatalogMutationIntent();
  return (
    <>
      <button type="button" onClick={() => setRerenderToken((value) => value + 1)}>
        bump-{rerenderToken}
      </button>
      <EditBillingPlanDialog
        open
        plan={planFixture}
        loading={false}
        errorMessage={errorMessage}
        onClearError={() => undefined}
        onClose={() => undefined}
        intent={intent}
        onSubmit={async () => undefined}
      />
    </>
  );
}

afterEach(() => {
  cleanup();
});

describe("CommercialCatalogDialogs lifecycle", () => {
  it("keeps server error and form values when parent rerenders", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const view = renderPage(<EditPlanDialogHarness errorMessage="Error de red" />);
    view.getByText("bump-0").click();
    assert.ok(view.getByText("Error de red"));
    assert.equal((view.getByLabelText("Nombre") as HTMLInputElement).value, planFixture.displayName);
    clearActiveTestQueryClients();
  });
});