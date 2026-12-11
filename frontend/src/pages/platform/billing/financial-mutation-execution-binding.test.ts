import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";
import { bindFinancialMutationExecution } from "./financial-mutation-execution-binding";

describe("bindFinancialMutationExecution", () => {
  it("does not mutate the engine after the captured key was cleared", () => {
    const engine = createBillingAdminRequestIntent();
    engine.begin({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: "company:obligation-a",
      payload: { amount: "1.000000" },
    });
    const capturedKey = engine.key;
    assert.ok(capturedKey);
    const bound = bindFinancialMutationExecution({
      engine,
      intentKey: capturedKey,
      ownerUserId: "admin-a",
    });
    bound.markInFlight();
    engine.forceClear();

    bound.markUncertain();
    assert.equal(engine.outcome, "idle");
    assert.equal(engine.key, null);
  });

  it("targets only the engine referenced by the snapshot", () => {
    const engineA = createBillingAdminRequestIntent();
    const engineB = createBillingAdminRequestIntent();
    engineA.begin({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: "company:obligation-a",
      payload: { amount: "1.000000" },
    });
    engineB.begin({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: "company:obligation-b",
      payload: { amount: "2.000000" },
    });
    const keyA = engineA.key;
    assert.ok(keyA);

    const boundA = bindFinancialMutationExecution({
      engine: engineA,
      intentKey: keyA,
      ownerUserId: "admin-a",
    });
    boundA.markInFlight();
    boundA.markUncertain();

    assert.equal(engineA.outcome, "uncertain");
    assert.equal(engineB.outcome, "idle");
    assert.ok(engineB.key);
  });
});