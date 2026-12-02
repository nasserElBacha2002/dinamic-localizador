import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import {
  assertExplicitCommercialTransition,
  assertTrialTermEffectiveWindow,
  inferDefaultContractKindForNewTerm,
} from "./billing-trial-contract";

describe("billing-trial-contract", () => {
  it("rejects trial without effective_to", () => {
    assert.throws(
      () =>
        assertTrialTermEffectiveWindow({
          contractKind: "STANDARD_TRIAL",
          effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
          effectiveTo: null,
        }),
      (error) => error instanceof AppError && error.code === "BILLING_TRIAL_TERM_END_REQUIRED",
    );
  });

  it("blocks implicit conversion from trial", () => {
    assert.throws(
      () =>
        assertExplicitCommercialTransition({
          previousKind: "STANDARD_TRIAL",
          nextKind: null,
        }),
      (error) =>
        error instanceof AppError && error.code === "BILLING_TRIAL_IMPLICIT_CONVERSION_BLOCKED",
    );
  });

  it("defaults paid kind only when previous term is not trial", () => {
    assert.equal(
      inferDefaultContractKindForNewTerm({
        explicitKind: undefined,
        previousKind: null,
      }),
      "STANDARD_PAID",
    );
    assert.equal(
      inferDefaultContractKindForNewTerm({
        explicitKind: undefined,
        previousKind: "STANDARD_TRIAL",
      }),
      null,
    );
  });
});