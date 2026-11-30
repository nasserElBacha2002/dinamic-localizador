import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, it } from "node:test";
import React from "react";
import { CreateNegotiatedAgreementDialog } from "./CompanyCommercialDialogs";
import { renderPage } from "../../../test/render-page";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";

function noopIntent() {
  const intent = createBillingAdminRequestIntent();
  return {
    beginIntent: () => "key-1",
    clearIntent: () => intent.clear(),
    releaseIntent: () => intent.release(),
    forceClearIntent: () => intent.forceClear(),
    markInFlight: () => intent.markInFlight(),
    markUncertain: () => intent.markUncertain(),
    markSettled: () => intent.markSettled(),
    isIntentLocked: () => intent.isLocked(),
    peekIntent: () => intent.key,
    peekOutcome: () => intent.outcome,
    peekBoundMutation: () => intent.getBoundMutation(),
  };
}

afterEach(() => {
  cleanup();
});

describe("CompanyCommercialDialogs interaction", () => {
  it("allows typing and clearing agreed amount", async () => {
    const view = renderPage(
      <CreateNegotiatedAgreementDialog
        open
        onClose={() => undefined}
        intent={noopIntent()}
        companyId="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        catalog={[]}
        onSubmit={async () => undefined}
      />,
    );

    const input = view.getByRole("textbox", { name: /Importe acordado/i }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "150.000000" } });
    await waitFor(() => assert.equal(input.value, "150.000000"));
    fireEvent.change(input, { target: { value: "" } });
    await waitFor(() => assert.equal(input.value, ""));
  });

  it("blocks submit without required plan", async () => {
    const view = renderPage(
      <CreateNegotiatedAgreementDialog
        open
        onClose={() => undefined}
        intent={noopIntent()}
        companyId="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        catalog={[]}
        onSubmit={async () => undefined}
      />,
    );

    fireEvent.click(view.getByRole("button", { name: "Registrar acuerdo" }));
    await waitFor(() => assert.ok(view.getByText("Seleccioná un plan.")));
  });
});