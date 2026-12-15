import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  isBillingFinancialSuspensionDryRun,
  isBillingFinancialSuspensionEnforcementEnabled,
  shouldExposeEffectiveFinancialSuspension,
  shouldPersistFinancialSuspensionChanges,
} from "./billing-financial-suspension-enforcement";

describe("billing financial suspension enforcement flags", () => {
  const keys = [
    "BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED",
    "BILLING_FINANCIAL_SUSPENSION_DRY_RUN",
  ] as const;
  const snapshot: Record<string, string | undefined> = {};

  afterEach(() => {
    for (const key of keys) {
      if (snapshot[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = snapshot[key];
      }
    }
  });

  it("defaults enforcement off and dry-run on", () => {
    for (const key of keys) {
      snapshot[key] = process.env[key];
      delete process.env[key];
    }
    assert.equal(isBillingFinancialSuspensionEnforcementEnabled(), false);
    assert.equal(isBillingFinancialSuspensionDryRun(), true);
    assert.equal(shouldExposeEffectiveFinancialSuspension(), false);
    assert.equal(shouldPersistFinancialSuspensionChanges(), false);
  });

  it("exposes effective suspension only when enforcement enabled", () => {
    snapshot.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
    process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = "true";
    assert.equal(shouldExposeEffectiveFinancialSuspension(), true);
  });
});