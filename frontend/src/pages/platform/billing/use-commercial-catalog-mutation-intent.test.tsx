import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { cleanup, render, renderHook } from "@testing-library/react";
import React from "react";
import { AuthContext, type AuthContextValue } from "../../../context/auth-context";
import type { PublicUser } from "../../../api/auth.api";
import {
  resetSharedCommercialCatalogMutationIntentsForTests,
  sharedCommercialCatalogMutationIntentForTests,
} from "./billing-commercial-catalog-mutation-intent-store";
import { useCommercialCatalogMutationIntent } from "./use-commercial-catalog-mutation-intent";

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

const planId = "33333333-3333-3333-3333-333333333333";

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

function AuthSwitch({ user, children }: { user: PublicUser | null; children: React.ReactNode }) {
  return <AuthContext.Provider value={buildAuthValue(user)}>{children}</AuthContext.Provider>;
}

beforeEach(() => {
  resetSharedCommercialCatalogMutationIntentsForTests();
});

afterEach(() => {
  resetSharedCommercialCatalogMutationIntentsForTests();
  cleanup();
});

describe("useCommercialCatalogMutationIntent", () => {
  it("exposes uncertain catalog intent on first render after remount", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthSwitch user={userA}>{children}</AuthSwitch>
    );
    const first = renderHook(() => useCommercialCatalogMutationIntent(), { wrapper });
    first.result.current.beginIntent({
      operation: "UPDATE_PLAN",
      resourceId: planId,
      payload: { displayName: "Plan", sortOrder: 1, isActive: true, isPublicForNewSubscription: true },
    });
    first.result.current.markUncertain();
    const persistedKey = first.result.current.peekIntent();
    first.unmount();

    const second = renderHook(() => useCommercialCatalogMutationIntent(), { wrapper });
    assert.equal(second.result.current.peekOutcome(), "uncertain");
    assert.equal(second.result.current.peekIntent(), persistedKey);
  });

  it("isolates peek state when admin changes within the same mounted hook", () => {
    const engine = sharedCommercialCatalogMutationIntentForTests(userA.id);
    engine.begin({
      operation: "UPDATE_PLAN",
      resourceId: planId,
      payload: { displayName: "Plan", sortOrder: 1, isActive: true, isPublicForNewSubscription: true },
    });
    engine.markUncertain();

    function OutcomeProbe() {
      const intent = useCommercialCatalogMutationIntent();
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
    assert.equal(sharedCommercialCatalogMutationIntentForTests(userA.id).outcome, "uncertain");
  });
});