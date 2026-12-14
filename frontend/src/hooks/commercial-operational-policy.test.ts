import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveCommercialOperationalPolicy } from "./commercial-operational-policy";

describe("deriveCommercialOperationalPolicy", () => {
  it("blocks new operational writes only for an expired trial", () => {
    const policy = deriveCommercialOperationalPolicy("TRIAL_EXPIRED_READ_ONLY", true);
    assert.equal(policy.blockNewEmployees, true);
    assert.equal(policy.blockNewOperations, true);
    assert.equal(policy.blockNewLocations, true);
    assert.equal(policy.blockNewAttendance, true);
    assert.equal(policy.blockImports, true);
    assert.equal(policy.allowQueries, true);
    assert.equal(policy.allowExports, true);
    assert.equal(policy.allowExistingAttendanceCheckout, true);
  });

  it("blocks operational writes for financial payment suspension", () => {
    const policy = deriveCommercialOperationalPolicy("FINANCIAL_PAYMENT_SUSPENDED", true);
    assert.equal(policy.financialPaymentSuspended, true);
    assert.equal(policy.blockNewAttendance, true);
    assert.match(policy.reason, /suspendido por mora/i);
  });

  it("leaves historical, paid, exempt and active trial clients unrestricted in the UI", () => {
    for (const restriction of ["NONE", "TRIAL_LIMITS", null, undefined]) {
      const policy = deriveCommercialOperationalPolicy(restriction, true);
      assert.equal(policy.expiredReadOnly, false);
      assert.equal(policy.blockNewEmployees, false);
      assert.equal(policy.blockImports, false);
    }
    assert.equal(deriveCommercialOperationalPolicy("TRIAL_EXPIRED_READ_ONLY", false).expiredReadOnly, false);
  });
});
