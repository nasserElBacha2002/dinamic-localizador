import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError } from "../../../utils/errors";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";
import { runCatalogMutation } from "./catalog-mutation-run";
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

describe("runCatalogMutation", () => {
  it("marks uncertain on network error and preserves adminRequestKey", async () => {
    const intent = createIntentHandle();
    intent.beginIntent({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "A" },
    });
    const keyBefore = intent.peekIntent();
    let captured: string | null = null;
    const result = await runCatalogMutation(intent, (message) => {
      captured = message;
    }, async () => {
      throw new ApiError("No se pudo conectar", "NETWORK_ERROR");
    });
    assert.equal(result.ok, false);
    assert.equal(intent.peekIntent(), keyBefore);
    assert.equal(intent.peekOutcome(), "uncertain");
    assert.ok(captured);
  });

  it("marks settled after confirmed validation error without releasing the key", async () => {
    const intent = createIntentHandle();
    intent.beginIntent({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "A" },
    });
    const result = await runCatalogMutation(intent, () => undefined, async () => {
      throw new ApiError("Monto inválido.", "VALIDATION_ERROR", 400);
    });
    assert.equal(result.ok, false);
    assert.equal(intent.peekOutcome(), "settled");
    assert.ok(intent.peekIntent());
  });

  it("skips duplicate submits while in_flight", async () => {
    const intent = createIntentHandle();
    intent.beginIntent({
      operation: "CREATE_PLAN",
      resourceId: "new",
      payload: { planCode: "P1" },
    });
    intent.markInFlight();
    let calls = 0;
    const skipped = await runCatalogMutation(intent, () => undefined, async () => {
      calls += 1;
      return "ok";
    });
    assert.equal(skipped.ok, false);
    assert.equal(skipped.skipped, true);
    assert.equal(calls, 0);
  });

  it("marks uncertain on HTTP 500 and preserves bound mutation", async () => {
    const intent = createIntentHandle();
    intent.beginIntent({
      operation: "CREATE_PLAN",
      resourceId: "new",
      payload: { planCode: "P1" },
    });
    const result = await runCatalogMutation(intent, () => undefined, async () => {
      throw new ApiError("Error interno", "INTERNAL_ERROR", 500);
    });
    assert.equal(result.ok, false);
    assert.equal(intent.peekOutcome(), "uncertain");
    assert.ok(intent.peekBoundMutation()?.adminRequestKey);
  });

  it("allows boundRetry only while outcome is uncertain", async () => {
    const intent = createIntentHandle();
    intent.beginIntent({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "A" },
    });
    intent.markInFlight();
    intent.markUncertain();
    let calls = 0;
    const retry = await runCatalogMutation(
      intent,
      () => undefined,
      async () => {
        calls += 1;
        return { id: "plan-1" };
      },
      { boundRetry: true },
    );
    assert.equal(retry.ok, true);
    assert.equal(calls, 1);
    assert.equal(intent.peekOutcome(), "idle");

    intent.beginIntent({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "B" },
    });
    const skipped = await runCatalogMutation(
      intent,
      () => undefined,
      async () => "x",
      { boundRetry: true },
    );
    assert.equal(skipped.ok, false);
    assert.equal(skipped.skipped, true);
  });

  it("keeps uncertain after boundRetry on idempotent 409 without definitive outcome", async () => {
    const intent = createIntentHandle();
    intent.beginIntent({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "A" },
    });
    intent.markInFlight();
    intent.markUncertain();
    const result = await runCatalogMutation(
      intent,
      () => undefined,
      async () => {
        throw new ApiError(
          "La clave de idempotencia administrativa ya fue utilizada.",
          "BILLING_CATALOG_ADMIN_REQUEST_EXISTS",
          409,
        );
      },
      { boundRetry: true },
    );
    assert.equal(result.ok, false);
    assert.equal(intent.peekOutcome(), "uncertain");
  });

  it("keeps uncertain after boundRetry on HTTP 403", async () => {
    const intent = createIntentHandle();
    intent.beginIntent({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "A" },
    });
    intent.markInFlight();
    intent.markUncertain();
    const keyBefore = intent.peekIntent();
    const result = await runCatalogMutation(
      intent,
      () => undefined,
      async () => {
        throw new ApiError("No autorizado", "FORBIDDEN", 403);
      },
      { boundRetry: true },
    );
    assert.equal(result.ok, false);
    assert.equal(intent.peekOutcome(), "uncertain");
    assert.equal(intent.peekIntent(), keyBefore);
  });
});