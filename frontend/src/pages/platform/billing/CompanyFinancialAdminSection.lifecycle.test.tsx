import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import React, { useState } from "react";
import type { BillingFinancialObligationListItem } from "../../../types/billing-financial-admin";
import { financialPaymentResourceId } from "./company-financial-bound-mutation";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const platformUser = {
  id: "user-1",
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

let paymentAttempts = 0;
let capturedIdempotencyKey: string | null = null;
let paymentHoldPromise: Promise<void> = Promise.resolve();
let releasePaymentHold: (() => void) | null = null;

mock.module(pathToFileURL(path.join(srcRoot, "hooks/useBillingFinancialAdmin.ts")).href, {
  namedExports: {
    billingFinancialAuthScope: () => ["billing-financial-auth", platformUser.id, "1"] as const,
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
      mutateAsync: async (input: { body: { idempotencyKey: string } }) => {
        paymentAttempts += 1;
        capturedIdempotencyKey = input.body.idempotencyKey;
        await paymentHoldPromise;
        const { ApiError } = await import("../../../utils/errors");
        throw new ApiError("Sin conexión.", "NETWORK_ERROR");
      },
    }),
    useRegisterFinancialReversal: () => ({
      isPending: false,
      mutateAsync: async () => ({ idempotentReplay: false }),
    }),
  },
});

afterEach(async () => {
  paymentAttempts = 0;
  capturedIdempotencyKey = null;
  paymentHoldPromise = Promise.resolve();
  releasePaymentHold = null;
  const { resetSharedFinancialMutationIntentsForTests } = await import(
    "./billing-financial-mutation-intent-store"
  );
  resetSharedFinancialMutationIntentsForTests();
  cleanup();
});

describe("CompanyFinancialAdminSection lifecycle", () => {
  it("remounts with visible uncertain payment recovery and equivalent retry", async () => {
    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CompanyFinancialAdminSection } = await import("./CompanyFinancialAdminSection");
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
    const persistedKey = shared.key;
    assert.ok(persistedKey);
    shared.markUncertain();

    function Harness() {
      const [mounted, setMounted] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setMounted((value) => !value)}>
            toggle-mount
          </button>
          {mounted ? <CompanyFinancialAdminSection showCompanyColumn /> : null}
        </>
      );
    }

    const view = renderPage(<Harness />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
    });

    await waitFor(() => assert.ok(view.getByText(/resultado incierto/i)));
    await waitFor(() => assert.ok(view.getByRole("button", { name: "Reintentar pago" })));

    fireEvent.click(view.getByText("toggle-mount"));
    await waitFor(() => assert.equal(view.queryByRole("button", { name: "Reintentar pago" }), null));

    fireEvent.click(view.getByText("toggle-mount"));
    await waitFor(() => assert.ok(view.getByText(/resultado incierto/i)));
    await waitFor(() => assert.ok(view.getByRole("button", { name: "Reintentar pago" })));
    fireEvent.click(view.getByRole("button", { name: "Reintentar pago" }));
    await waitFor(() => assert.equal(paymentAttempts, 1));
    assert.equal(capturedIdempotencyKey, persistedKey);

    clearActiveTestQueryClients();
  });

  it("shows uncertain recovery after remount when an in-flight payment later fails", async () => {
    paymentHoldPromise = new Promise<void>((resolve) => {
      releasePaymentHold = resolve;
    });

    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { CompanyFinancialAdminSection } = await import("./CompanyFinancialAdminSection");

    function Harness() {
      const [mounted, setMounted] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setMounted((value) => !value)}>
            toggle-mount
          </button>
          {mounted ? <CompanyFinancialAdminSection showCompanyColumn /> : null}
        </>
      );
    }

    const view = renderPage(<Harness />, {
      auth: { user: platformUser, isAuthenticated: true, token: "token" },
    });

    fireEvent.click(view.getByRole("button", { name: "Registrar pago" }));
    await waitFor(() => view.getByRole("button", { name: "Continuar" }));
    fireEvent.click(view.getByRole("button", { name: "Continuar" }));
    await waitFor(() => view.getByRole("button", { name: "Confirmar pago" }));
    fireEvent.click(view.getByRole("button", { name: "Confirmar pago" }));
    await waitFor(() => assert.equal(paymentAttempts, 1));

    const store = await import("./billing-financial-mutation-intent-store");

    fireEvent.click(view.getByText("toggle-mount"));
    assert.ok(releasePaymentHold);
    releasePaymentHold?.();
    releasePaymentHold = null;
    await waitFor(() =>
      assert.equal(
        store.sharedFinancialMutationIntentForTests(platformUser.id, "payment").outcome,
        "uncertain",
      ),
    );

    fireEvent.click(view.getByText("toggle-mount"));
    await waitFor(() => assert.ok(view.getByText(/resultado incierto/i)));
    await waitFor(() => assert.ok(view.getByRole("button", { name: "Reintentar pago" })));

    assert.equal(
      store.sharedFinancialMutationIntentForTests(platformUser.id, "payment").outcome,
      "uncertain",
    );

    clearActiveTestQueryClients();
  });
});