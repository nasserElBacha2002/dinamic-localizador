import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, it } from "node:test";
import React, { useState } from "react";
import type { BillingFinancialObligationListItem } from "../../../types/billing-financial-admin";
import { ApiError } from "../../../utils/errors";
import type { RegisterFinancialPaymentInput, RegisterFinancialReversalInput } from "../../../types/billing-financial-admin";
import { RegisterFinancialPaymentDialog, ReverseFinancialPaymentDialog } from "./CompanyFinancialDialogs";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";
import { useCatalogMutationIntent } from "./use-catalog-mutation-intent";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";
import { financialReversalResourceId } from "./company-financial-bound-mutation";
import { renderPage } from "../../../test/render-page";
import { AuthContext, type AuthContextValue } from "../../../context/auth-context";
import { useBillingFinancialMutationIntent } from "./use-billing-financial-mutation-intent";
import {
  resetSharedFinancialMutationIntentsForTests,
  sharedFinancialMutationIntentForTests,
} from "./billing-financial-mutation-intent-store";
import { financialPaymentResourceId } from "./company-financial-bound-mutation";
import type { PublicUser } from "../../../api/auth.api";

function uncertainReversalIntentHandle(resourceId: string): CatalogMutationIntentHandle {
  const intent = createBillingAdminRequestIntent();
  intent.begin({
    operation: "REGISTER_FINANCIAL_REVERSAL",
    resourceId,
    payload: { reversalReason: "Transferencia duplicada" },
  });
  intent.markUncertain();
  return {
    beginIntent: (scope) => intent.begin(scope),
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

const itemFixture: BillingFinancialObligationListItem = {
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

type PaymentConfirmTarget = {
  companyId: string;
  obligationId: string;
  body: RegisterFinancialPaymentInput;
};

function PaymentHarness({
  onConfirm,
}: {
  onConfirm: (input: PaymentConfirmTarget) => Promise<void>;
}) {
  const intent = useCatalogMutationIntent();
  return (
    <RegisterFinancialPaymentDialog
      open
      item={itemFixture}
      intent={intent}
      onClose={() => undefined}
      onConfirm={onConfirm}
    />
  );
}

const platformUserA: PublicUser = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "admin-a@example.com",
  name: "Admin A",
  role: "ADMIN",
  isPlatformAdmin: true,
};

const platformUserB: PublicUser = {
  ...platformUserA,
  id: "22222222-2222-2222-2222-222222222222",
  email: "admin-b@example.com",
  name: "Admin B",
};

const itemFixtureB: BillingFinancialObligationListItem = {
  ...itemFixture,
  obligation: {
    ...itemFixture.obligation,
    id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
  },
  pendingBalance: "50.000000",
};

function buildAuthValue(user: PublicUser): AuthContextValue {
  return {
    user,
    token: "token",
    isLoading: false,
    isAuthenticated: true,
    login: async () => ({ token: "token", user: platformUserA, requiresTwoFactor: false }),
    completeTwoFactorLogin: () => undefined,
    logout: () => undefined,
  };
}

afterEach(() => {
  resetSharedFinancialMutationIntentsForTests();
  cleanup();
});

describe("CompanyFinancialDialogs interaction", () => {
  it("allows retry after uncertain network error with the same intent key", async () => {
    let attempts = 0;
    const bodies: PaymentConfirmTarget[] = [];
    const view = renderPage(
      <PaymentHarness
        onConfirm={async (target) => {
          attempts += 1;
          bodies.push(target);
          if (attempts === 1) {
            throw new ApiError("Sin conexión.", "NETWORK_ERROR");
          }
        }}
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Continuar" }));
    await waitFor(() => view.getByRole("button", { name: "Confirmar pago" }));
    fireEvent.click(view.getByRole("button", { name: "Confirmar pago" }));
    await waitFor(() => assert.ok(view.getByRole("button", { name: "Reintentar pago" })));
    fireEvent.click(view.getByRole("button", { name: "Reintentar pago" }));
    await waitFor(() => assert.equal(attempts, 2));
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0]!.body.idempotencyKey, bodies[1]!.body.idempotencyKey);
    assert.deepEqual(bodies[0]!.body, bodies[1]!.body);
    assert.equal(bodies[0]!.companyId, itemFixture.companyId);
    assert.equal(bodies[0]!.obligationId, itemFixture.obligation.id);
  });

  it("keeps dialog mounted after parent hides payment item while uncertain", async () => {
    const Harness = () => {
      const [open, setOpen] = useState(true);
      const intent = useCatalogMutationIntent();
      return (
        <>
          <button type="button" onClick={() => setOpen(false)}>
            hide
          </button>
          <RegisterFinancialPaymentDialog
            open={open || intent.peekOutcome() === "uncertain"}
            item={itemFixture}
            intent={intent}
            onClose={() => setOpen(false)}
            onConfirm={async () => {
              throw new ApiError("Sin conexión.", "NETWORK_ERROR");
            }}
          />
        </>
      );
    };
    const view = renderPage(<Harness />);
    fireEvent.click(view.getByRole("button", { name: "Continuar" }));
    await waitFor(() => view.getByRole("button", { name: "Confirmar pago" }));
    fireEvent.click(view.getByRole("button", { name: "Confirmar pago" }));
    await waitFor(() => assert.ok(view.getByRole("button", { name: "Reintentar pago" })));
    fireEvent.click(view.getByText("hide"));
    await waitFor(() => assert.ok(view.getByRole("button", { name: "Reintentar pago" })));
  });

  it("retries uncertain reversal from bound resource without payment prop or selected row", async () => {
    const companyId = itemFixture.companyId;
    const obligationId = itemFixture.obligation.id;
    const paymentMovementId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    const resourceId = financialReversalResourceId(companyId, obligationId, paymentMovementId);

    const bodies: Array<{
      companyId: string;
      obligationId: string;
      paymentMovementId: string;
      body: RegisterFinancialReversalInput;
    }> = [];

    const intent = uncertainReversalIntentHandle(resourceId);

    function ReversalHarness() {
      return (
        <ReverseFinancialPaymentDialog
          open
          payment={null}
          companyId="cccccccc-cccc-cccc-cccc-cccccccccccc"
          obligationId="99999999-9999-9999-9999-999999999999"
          intent={intent}
          onClose={() => undefined}
          onConfirm={async (target) => {
            bodies.push(target);
            if (bodies.length === 1) {
              throw new ApiError("Sin conexión.", "NETWORK_ERROR");
            }
          }}
        />
      );
    }

    const view = renderPage(<ReversalHarness />);
    await waitFor(() => view.getByRole("button", { name: "Reintentar reversión" }));
    fireEvent.click(view.getByRole("button", { name: "Reintentar reversión" }));
    await waitFor(() => assert.equal(bodies.length, 1));
    fireEvent.click(view.getByRole("button", { name: "Reintentar reversión" }));
    await waitFor(() => assert.equal(bodies.length, 2));
    assert.equal(bodies[0]!.companyId, companyId);
    assert.equal(bodies[0]!.obligationId, obligationId);
    assert.equal(bodies[0]!.paymentMovementId, paymentMovementId);
    assert.equal(bodies[0]!.body.idempotencyKey, bodies[1]!.body.idempotencyKey);
    assert.deepEqual(bodies[0]!.body, bodies[1]!.body);
  });

  it("isolates overlapping payments when admins switch within the real payment dialog", async () => {
    const gates: Array<{ release: () => void }> = [];

    function PaymentIntentShell({
      user,
      item,
    }: {
      user: PublicUser;
      item: BillingFinancialObligationListItem;
    }) {
      const intent = useBillingFinancialMutationIntent("payment");
      return (
        <RegisterFinancialPaymentDialog
          open
          item={item}
          intent={intent}
          intentSessionKey={user.id}
          onClose={() => undefined}
          onConfirm={async () => {
            await new Promise<void>((resolve) => {
              gates.push({ release: resolve });
            });
            if (user.id === platformUserA.id) {
              throw new ApiError("Sin conexión.", "NETWORK_ERROR");
            }
          }}
        />
      );
    }

    function Harness() {
      const [user, setUser] = useState(platformUserA);
      const [item, setItem] = useState(itemFixture);
      return (
        <AuthContext.Provider value={buildAuthValue(user)}>
          <button
            type="button"
            onClick={() => {
              setUser(platformUserB);
              setItem(itemFixtureB);
            }}
          >
            switch-admin
          </button>
          <PaymentIntentShell user={user} item={item} />
        </AuthContext.Provider>
      );
    }

    const view = renderPage(<Harness />);
    fireEvent.click(view.getByRole("button", { name: "Continuar" }));
    await waitFor(() => view.getByRole("button", { name: "Confirmar pago" }));
    fireEvent.click(view.getByRole("button", { name: "Confirmar pago" }));
    assert.equal(gates.length, 1);

    fireEvent.click(view.getByText("switch-admin"));
    fireEvent.click(view.getByRole("button", { name: "Continuar" }));
    await waitFor(() => view.getByRole("button", { name: "Confirmar pago" }));
    fireEvent.click(view.getByRole("button", { name: "Confirmar pago" }));
    assert.equal(gates.length, 2);

    const engineA = sharedFinancialMutationIntentForTests(platformUserA.id, "payment");
    const engineB = sharedFinancialMutationIntentForTests(platformUserB.id, "payment");
    const keyA = engineA.key;
    const keyB = engineB.key;
    assert.ok(keyA);
    assert.ok(keyB);
    assert.notEqual(keyA, keyB);

    gates[1]!.release();
    await waitFor(() => assert.equal(engineB.outcome, "idle"));
    assert.equal(engineB.key, null);
    assert.equal(engineA.outcome, "in_flight");
    assert.equal(engineA.key, keyA);

    gates[0]!.release();
    await waitFor(() => assert.equal(engineA.outcome, "uncertain"));
    assert.equal(engineA.key, keyA);
    assert.equal(
      engineA.getBoundMutation()?.resourceId,
      financialPaymentResourceId(itemFixture.companyId, itemFixture.obligation.id),
    );
    assert.equal(engineB.outcome, "idle");
  });
});