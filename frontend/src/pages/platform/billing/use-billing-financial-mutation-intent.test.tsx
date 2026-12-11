import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { cleanup, render, renderHook } from "@testing-library/react";
import React from "react";
import { AuthContext, type AuthContextValue } from "../../../context/auth-context";
import type { PublicUser } from "../../../api/auth.api";
import { ApiError } from "../../../utils/errors";
import { financialPaymentResourceId } from "./company-financial-bound-mutation";
import { runFinancialMutation } from "./financial-mutation-run";
import {
  hasSharedFinancialMutationIntentForTests,
  resetSharedFinancialMutationIntentsForTests,
  sharedFinancialMutationIntentForTests,
} from "./billing-financial-mutation-intent-store";
import {
  billingFinancialMutationIntentEngineForTests,
  useBillingFinancialMutationIntent,
  type FinancialMutationIntent,
} from "./use-billing-financial-mutation-intent";

const userA: PublicUser = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "admin-a@example.com",
  name: "Admin A",
  role: "ADMIN",
  isPlatformAdmin: true,
};

const userB: PublicUser = {
  ...userA,
  id: "22222222-2222-2222-2222-222222222222",
  email: "admin-b@example.com",
  name: "Admin B",
};

function buildAuthValue(user: PublicUser | null): AuthContextValue {
  return {
    user,
    token: user ? "token" : null,
    isLoading: false,
    isAuthenticated: Boolean(user),
    login: async () => ({ token: "token", user: userA, requiresTwoFactor: false }),
    completeTwoFactorLogin: () => undefined,
    logout: () => undefined,
  };
}

function AuthSwitch({
  user,
  children,
}: {
  user: PublicUser | null;
  children: React.ReactNode;
}) {
  return <AuthContext.Provider value={buildAuthValue(user)}>{children}</AuthContext.Provider>;
}

const scopeFixture = {
  companyId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  obligationId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
};

function beginUncertainPayment(intent: ReturnType<typeof useBillingFinancialMutationIntent>) {
  intent.beginIntent({
    operation: "REGISTER_FINANCIAL_PAYMENT",
    resourceId: financialPaymentResourceId(scopeFixture.companyId, scopeFixture.obligationId),
    payload: {
      amount: "10.000000",
      currency: "USD",
      effectiveAtUtc: "2027-01-10T17:30:00.000Z",
      bankTransferReference: null,
      notes: null,
    },
  });
  intent.markInFlight();
  intent.markUncertain();
}

function buildPaymentScope(obligationId: string, amount: string) {
  return {
    operation: "REGISTER_FINANCIAL_PAYMENT" as const,
    resourceId: financialPaymentResourceId(scopeFixture.companyId, obligationId),
    payload: {
      amount,
      currency: "USD",
      effectiveAtUtc: "2027-01-01T00:00:00.000Z",
    },
  };
}

function deferredGate(): { gate: Promise<void>; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

function seedUncertainPayment(userId: string) {
  const engine = sharedFinancialMutationIntentForTests(userId, "payment");
  engine.begin({
    operation: "REGISTER_FINANCIAL_PAYMENT",
    resourceId: financialPaymentResourceId(scopeFixture.companyId, scopeFixture.obligationId),
    payload: {
      amount: "10.000000",
      currency: "USD",
      effectiveAtUtc: "2027-01-10T17:30:00.000Z",
    },
  });
  engine.markInFlight();
  engine.markUncertain();
}

beforeEach(() => {
  resetSharedFinancialMutationIntentsForTests();
});

afterEach(() => {
  resetSharedFinancialMutationIntentsForTests();
  cleanup();
});

describe("useBillingFinancialMutationIntent", () => {
  it("exposes uncertain payment intent on first render after remount", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthSwitch user={userA}>{children}</AuthSwitch>
    );
    const first = renderHook(() => useBillingFinancialMutationIntent("payment"), { wrapper });
    beginUncertainPayment(first.result.current);
    const persistedKey = first.result.current.peekIntent();
    const engineBefore = sharedFinancialMutationIntentForTests(userA.id, "payment");
    first.unmount();

    const second = renderHook(() => useBillingFinancialMutationIntent("payment"), { wrapper });
    assert.equal(second.result.current.peekOutcome(), "uncertain");
    assert.equal(second.result.current.peekIntent(), persistedKey);
    assert.equal(sharedFinancialMutationIntentForTests(userA.id, "payment"), engineBefore);
  });

  it("keeps stable map instance while clearing resolved content", async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthSwitch user={userA}>{children}</AuthSwitch>
    );
    const hook = renderHook(() => useBillingFinancialMutationIntent("payment"), { wrapper });
    const engineRef = sharedFinancialMutationIntentForTests(userA.id, "payment");
    hook.result.current.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(scopeFixture.companyId, scopeFixture.obligationId),
      payload: { amount: "1.000000", currency: "USD", effectiveAtUtc: "2027-01-01T00:00:00.000Z" },
    });

    await runFinancialMutation(hook.result.current, () => undefined, async () => "ok");

    assert.equal(hook.result.current.peekOutcome(), "idle");
    assert.equal(hasSharedFinancialMutationIntentForTests(userA.id, "payment"), true);
    assert.equal(sharedFinancialMutationIntentForTests(userA.id, "payment"), engineRef);
  });

  it("isolates peek state when admin changes within the same mounted hook", () => {
    seedUncertainPayment(userA.id);

    function OutcomeProbe() {
      const intent = useBillingFinancialMutationIntent("payment");
      return <span data-testid="outcome">{intent.peekOutcome()}</span>;
    }

    function Shell({ user }: { user: PublicUser }) {
      return (
        <AuthSwitch user={user}>
          <OutcomeProbe />
        </AuthSwitch>
      );
    }

    const view = render(<Shell user={userA} />);
    assert.equal(view.getByTestId("outcome").textContent, "uncertain");

    view.rerender(<Shell user={userB} />);
    assert.equal(view.getByTestId("outcome").textContent, "idle");
    assert.equal(sharedFinancialMutationIntentForTests(userA.id, "payment").outcome, "uncertain");
  });

  it("does not let a late completion from admin A alter admin B after switch", async () => {
    const hookA = renderHook(() => useBillingFinancialMutationIntent("payment"), {
      wrapper: ({ children }) => <AuthSwitch user={userA}>{children}</AuthSwitch>,
    });
    beginUncertainPayment(hookA.result.current);

    const hookB = renderHook(() => useBillingFinancialMutationIntent("payment"), {
      wrapper: ({ children }) => <AuthSwitch user={userB}>{children}</AuthSwitch>,
    });
    const bKey = hookB.result.current.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(scopeFixture.companyId, "cccccccc-cccc-cccc-cccc-cccccccccccc"),
      payload: { amount: "1.000000", currency: "USD", effectiveAtUtc: "2027-01-01T00:00:00.000Z" },
    });

    await runFinancialMutation(hookA.result.current, () => undefined, async () => {
      throw new ApiError("Sin conexión.", "NETWORK_ERROR");
    });

    assert.equal(hookB.result.current.peekOutcome(), "idle");
    assert.equal(hookB.result.current.peekIntent(), bKey);
    assert.equal(sharedFinancialMutationIntentForTests(userA.id, "payment").outcome, "uncertain");
  });

  it("runs two consecutive operations without remounting the hook", async () => {
    const hook = renderHook(() => useBillingFinancialMutationIntent("payment"), {
      wrapper: ({ children }) => <AuthSwitch user={userA}>{children}</AuthSwitch>,
    });

    hook.result.current.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(scopeFixture.companyId, scopeFixture.obligationId),
      payload: { amount: "1.000000", currency: "USD", effectiveAtUtc: "2027-01-01T00:00:00.000Z" },
    });
    await runFinancialMutation(hook.result.current, () => undefined, async () => "ok");
    assert.equal(hook.result.current.peekOutcome(), "idle");

    const secondKey = hook.result.current.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(scopeFixture.companyId, "dddddddd-dddd-dddd-dddd-dddddddddddd"),
      payload: { amount: "2.000000", currency: "USD", effectiveAtUtc: "2027-02-01T00:00:00.000Z" },
    });
    assert.ok(secondKey);
    assert.equal(hook.result.current.peekOutcome(), "idle");
  });

  it("finishes a late in-flight request after admin switch without exposing it to the new admin", async () => {
    const intentCapture: {
      current: ReturnType<typeof useBillingFinancialMutationIntent> | null;
    } = { current: null };

    function MutableIntentProbe() {
      const intent = useBillingFinancialMutationIntent("payment");
      React.useLayoutEffect(() => {
        intentCapture.current = intent;
      }, [intent]);
      return <span data-testid="outcome">{intent.peekOutcome()}</span>;
    }

    function Shell({ user }: { user: PublicUser }) {
      return (
        <AuthSwitch user={user}>
          <MutableIntentProbe />
        </AuthSwitch>
      );
    }

    const view = render(<Shell user={userA} />);
    assert.ok(intentCapture.current);
    intentCapture.current.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(scopeFixture.companyId, scopeFixture.obligationId),
      payload: { amount: "1.000000", currency: "USD", effectiveAtUtc: "2027-01-01T00:00:00.000Z" },
    });

    let finishLate!: () => void;
    const lateAction = new Promise<void>((resolve) => {
      finishLate = resolve;
    });
    const lateRun = runFinancialMutation(intentCapture.current, () => undefined, async () => {
      await lateAction;
      throw new ApiError("Sin conexión.", "NETWORK_ERROR");
    });

    view.rerender(<Shell user={userB} />);
    assert.equal(view.getByTestId("outcome").textContent, "idle");

    finishLate();
    await lateRun;

    assert.equal(view.getByTestId("outcome").textContent, "idle");
    assert.equal(sharedFinancialMutationIntentForTests(userA.id, "payment").outcome, "uncertain");
  });

  it("hides recovery when platform permissions are lost during in-flight work", () => {
    const intentCapture: {
      current: ReturnType<typeof useBillingFinancialMutationIntent> | null;
    } = { current: null };

    function MutableIntentProbe() {
      const intent = useBillingFinancialMutationIntent("payment");
      React.useLayoutEffect(() => {
        intentCapture.current = intent;
      }, [intent]);
      return <span data-testid="outcome">{intent.peekOutcome()}</span>;
    }

    function Shell({ user }: { user: PublicUser }) {
      return (
        <AuthSwitch user={user}>
          <MutableIntentProbe />
        </AuthSwitch>
      );
    }

    const view = render(<Shell user={userA} />);
    assert.ok(intentCapture.current);
    intentCapture.current.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(scopeFixture.companyId, scopeFixture.obligationId),
      payload: { amount: "1.000000", currency: "USD", effectiveAtUtc: "2027-01-01T00:00:00.000Z" },
    });
    intentCapture.current.markInFlight();

    view.rerender(<Shell user={{ ...userA, isPlatformAdmin: false }} />);
    assert.equal(view.getByTestId("outcome").textContent, "idle");
    assert.ok(intentCapture.current);
    assert.equal(intentCapture.current.isIntentLocked(), false);
    assert.equal(sharedFinancialMutationIntentForTests(userA.id, "payment").outcome, "in_flight");
  });

  it("keeps overlapping admin A and B payments independent when B completes first", async () => {
    const intentCapture: { current: FinancialMutationIntent | null } = { current: null };

    function MutableIntentProbe() {
      const intent = useBillingFinancialMutationIntent("payment");
      React.useLayoutEffect(() => {
        intentCapture.current = intent;
      }, [intent]);
      return null;
    }

    function Shell({ user }: { user: PublicUser }) {
      return (
        <AuthSwitch user={user}>
          <MutableIntentProbe />
        </AuthSwitch>
      );
    }

    const view = render(<Shell user={userA} />);
    assert.ok(intentCapture.current);
    const scopeA = buildPaymentScope(scopeFixture.obligationId, "1.000000");
    const keyA = intentCapture.current.beginIntent(scopeA);
    const gateA = deferredGate();
    const runA = runFinancialMutation(intentCapture.current, () => undefined, async () => {
      await gateA.gate;
      throw new ApiError("Sin conexión.", "NETWORK_ERROR");
    });

    view.rerender(<Shell user={userB} />);
    assert.ok(intentCapture.current);
    const scopeB = buildPaymentScope("cccccccc-cccc-cccc-cccc-cccccccccccc", "2.000000");
    const keyB = intentCapture.current.beginIntent(scopeB);
    const gateB = deferredGate();
    const runB = runFinancialMutation(intentCapture.current, () => undefined, async () => {
      await gateB.gate;
      return "ok";
    });

    gateB.release();
    await runB;

    const engineA = sharedFinancialMutationIntentForTests(userA.id, "payment");
    const engineB = sharedFinancialMutationIntentForTests(userB.id, "payment");
    assert.equal(engineB.outcome, "idle");
    assert.equal(engineB.key, null);
    assert.equal(engineA.outcome, "in_flight");
    assert.equal(engineA.key, keyA);
    assert.equal(engineA.getBoundMutation()?.adminRequestKey, keyA);
    assert.equal(engineA.getBoundMutation()?.payload.amount, scopeA.payload.amount);

    gateA.release();
    await runA;

    assert.equal(engineA.outcome, "uncertain");
    assert.equal(engineA.key, keyA);
    assert.equal(engineA.getBoundMutation()?.payload.amount, scopeA.payload.amount);
    assert.equal(engineB.outcome, "idle");
    assert.equal(intentCapture.current.peekOutcome(), "idle");
    assert.notEqual(keyA, keyB);
  });

  it("keeps overlapping admin A and B payments independent when A completes first", async () => {
    const intentCapture: { current: FinancialMutationIntent | null } = { current: null };

    function MutableIntentProbe() {
      const intent = useBillingFinancialMutationIntent("payment");
      React.useLayoutEffect(() => {
        intentCapture.current = intent;
      }, [intent]);
      return null;
    }

    function Shell({ user }: { user: PublicUser }) {
      return (
        <AuthSwitch user={user}>
          <MutableIntentProbe />
        </AuthSwitch>
      );
    }

    const view = render(<Shell user={userA} />);
    assert.ok(intentCapture.current);
    const scopeA = buildPaymentScope(scopeFixture.obligationId, "1.000000");
    const keyA = intentCapture.current.beginIntent(scopeA);
    const gateA = deferredGate();
    const runA = runFinancialMutation(intentCapture.current, () => undefined, async () => {
      await gateA.gate;
      throw new ApiError("Sin conexión.", "NETWORK_ERROR");
    });

    view.rerender(<Shell user={userB} />);
    const scopeB = buildPaymentScope("cccccccc-cccc-cccc-cccc-cccccccccccc", "2.000000");
    const keyB = intentCapture.current!.beginIntent(scopeB);
    const gateB = deferredGate();
    const runB = runFinancialMutation(intentCapture.current, () => undefined, async () => {
      await gateB.gate;
      return "ok";
    });

    gateA.release();
    await runA;

    const engineA = sharedFinancialMutationIntentForTests(userA.id, "payment");
    const engineB = sharedFinancialMutationIntentForTests(userB.id, "payment");
    assert.equal(engineA.outcome, "uncertain");
    assert.equal(engineA.key, keyA);
    assert.equal(engineB.outcome, "in_flight");
    assert.equal(engineB.key, keyB);

    gateB.release();
    await runB;

    assert.equal(engineB.outcome, "idle");
    assert.equal(engineA.outcome, "uncertain");
    assert.equal(engineA.getBoundMutation()?.adminRequestKey, keyA);
    assert.equal(engineB.key, null);
  });

  it("does not expose stored uncertain intents without platform admin privileges", () => {
    beginUncertainPayment(billingFinancialMutationIntentEngineForTests(userA.id, "payment"));

    const view = renderHook(() => useBillingFinancialMutationIntent("payment"), {
      wrapper: ({ children }) => <AuthSwitch user={{ ...userA, isPlatformAdmin: false }}>{children}</AuthSwitch>,
    });
    assert.equal(view.result.current.peekOutcome(), "idle");
  });
});