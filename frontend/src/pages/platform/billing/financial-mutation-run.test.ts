import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError } from "../../../utils/errors";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";
import { runFinancialMutation } from "./financial-mutation-run";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

function intentHandle(): CatalogMutationIntentHandle {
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

describe("financial-mutation-run", () => {
  it("preserves idempotency intent on uncertain network failures", async () => {
    const intent = intentHandle();
    intent.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: "c1:o1",
      payload: { amount: "10.000000" },
    });
    const result = await runFinancialMutation(intent, () => undefined, async () => {
      throw new ApiError("network", "NETWORK_ERROR");
    });
    assert.equal(result.ok, false);
    assert.equal(intent.peekOutcome(), "uncertain");
    assert.ok(intent.peekIntent());
  });

  it("releases intent after definitive validation errors", async () => {
    const intent = intentHandle();
    intent.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: "c1:o1",
      payload: { amount: "10.000000" },
    });
    const result = await runFinancialMutation(intent, () => undefined, async () => {
      throw new ApiError("invalid", "VALIDATION_ERROR", 400);
    });
    assert.equal(result.ok, false);
    assert.equal(intent.peekOutcome(), "settled");
  });

  it("skips duplicate submits while in_flight but allows uncertain boundRetry", async () => {
    const intent = intentHandle();
    intent.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: "c1:o1",
      payload: { amount: "10.000000" },
    });
    intent.markInFlight();
    const skipped = await runFinancialMutation(intent, () => undefined, async () => "ok");
    assert.equal(skipped.ok, false);
    assert.equal(skipped.skipped, true);

    intent.markUncertain();
    let attempts = 0;
    const retried = await runFinancialMutation(
      intent,
      () => undefined,
      async () => {
        attempts += 1;
        return "ok";
      },
      { boundRetry: true },
    );
    assert.equal(retried.ok, true);
    assert.equal(attempts, 1);
    assert.equal(intent.peekOutcome(), "idle");
  });
});