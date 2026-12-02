import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";
import { retryBoundCatalogMutation } from "./catalog-bound-mutation";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

function createIntentHandle(): CatalogMutationIntentHandle {
  const intent = createBillingAdminRequestIntent();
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

describe("retryBoundCatalogMutation", () => {
  it("replays the stored payload and adminRequestKey for CREATE_PLAN", async () => {
    const intent = createIntentHandle();
    const scope = {
      operation: "CREATE_PLAN" as const,
      resourceId: "new",
      payload: {
        planCode: "P99",
        displayName: "Plan",
        description: null,
        planKind: "STANDARD",
        sortOrder: 0,
        isActive: true,
      },
    };
    const adminRequestKey = intent.beginIntent(scope);
    intent.markInFlight();
    intent.markUncertain();

    let captured: Record<string, unknown> | null = null;
    const ok = await retryBoundCatalogMutation(
      { ...scope, adminRequestKey },
      {
        intent,
        setError: () => undefined,
        createPlan: async (input) => {
          captured = input;
          return { id: "plan-new" };
        },
        updatePlan: async () => undefined,
        createTier: async () => undefined,
        updateTier: async () => undefined,
        publishPrice: async () => undefined,
      },
    );
    assert.equal(ok, true);
    assert.deepEqual(captured, {
      planCode: "P99",
      displayName: "Plan",
      description: null,
      marketingBadge: null,
      marketingDrive: null,
      marketingDescription: null,
      marketingFeatures: null,
      planKind: "STANDARD",
      sortOrder: 0,
      isActive: true,
      adminRequestKey,
    });
  });

  it("refuses bound retry when scope resourceId does not match", async () => {
    const intent = createIntentHandle();
    const scope = {
      operation: "UPDATE_PLAN" as const,
      resourceId: "plan-a",
      payload: { displayName: "A" },
    };
    const adminRequestKey = intent.beginIntent(scope);
    intent.markInFlight();
    intent.markUncertain();
    const ok = await retryBoundCatalogMutation(
      { ...scope, adminRequestKey },
      {
        intent,
        setError: () => undefined,
        createPlan: async () => undefined,
        updatePlan: async () => undefined,
        createTier: async () => undefined,
        updateTier: async () => undefined,
        publishPrice: async () => undefined,
      },
      { operation: "UPDATE_PLAN", resourceId: "plan-b" },
    );
    assert.equal(ok, false);
    assert.equal(intent.peekOutcome(), "uncertain");
  });
});