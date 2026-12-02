import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, it } from "node:test";
import React, { useState } from "react";
import { CreateBillingPlanDialog } from "./CommercialCatalogDialogs";
import { useCatalogMutationIntent } from "./use-catalog-mutation-intent";

function CreatePlanDialogHarness() {
  const [rerenderToken, setRerenderToken] = useState(0);
  const intent = useCatalogMutationIntent();
  return (
    <>
      <button type="button" onClick={() => setRerenderToken((value) => value + 1)}>
        bump-{rerenderToken}
      </button>
      <CreateBillingPlanDialog
        open
        loading={false}
        errorMessage={null}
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

describe("CommercialCatalogDialogs interaction", () => {
  it("keeps typed values across rerenders in create plan form", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const view = renderPage(<CreatePlanDialogHarness />);
    const codeInput = view.getByLabelText("Código") as HTMLInputElement;
    fireEvent.change(codeInput, { target: { value: "PLAN-NEW" } });
    fireEvent.change(view.getByLabelText("Nombre"), { target: { value: "Plan nuevo" } });
    view.getByText("bump-0").click();
    assert.equal(codeInput.value, "PLAN-NEW");
    assert.equal((view.getByLabelText("Nombre") as HTMLInputElement).value, "Plan nuevo");
    clearActiveTestQueryClients();
  });

  it("toggles plan activo switch without throwing", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const view = renderPage(<CreatePlanDialogHarness />);
    const toggle = view.getByLabelText("Plan activo") as HTMLInputElement;
    assert.equal(toggle.checked, true);
    fireEvent.click(toggle);
    assert.equal(toggle.checked, false);
    fireEvent.click(toggle);
    assert.equal(toggle.checked, true);
    clearActiveTestQueryClients();
  });
});