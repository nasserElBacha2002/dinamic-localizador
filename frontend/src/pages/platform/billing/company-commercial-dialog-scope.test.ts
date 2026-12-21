import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";
import { companyCommercialResourceId } from "./company-commercial-bound-mutation";
import {
  companyCommercialUncertainBound,
  shouldMountCompanyCommercialDialog,
} from "./company-commercial-dialog-scope";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";

function intentHandleForBound(
  operation: "MODIFY_CONTRACTUAL_TERMS",
  companyId: string,
  subscriptionId: string,
): CatalogMutationIntentHandle {
  const intent = createBillingAdminRequestIntent();
  intent.begin({
    operation,
    resourceId: companyCommercialResourceId(companyId, subscriptionId),
    payload: { agreedAmount: "10.000000" },
  });
  intent.markInFlight();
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

describe("company commercial dialog scope", () => {
  it("scopes uncertain commercial bound to the active company", () => {
    const companyA = "11111111-1111-1111-1111-111111111111";
    const companyB = "33333333-3333-3333-3333-333333333333";
    const subscriptionId = "22222222-2222-2222-2222-222222222222";
    const handle = intentHandleForBound("MODIFY_CONTRACTUAL_TERMS", companyA, subscriptionId);
    assert.ok(companyCommercialUncertainBound(companyA, handle));
    assert.equal(companyCommercialUncertainBound(companyB, handle), null);
    assert.equal(companyCommercialUncertainBound(null, handle), null);
  });

  it("mounts revision dialog while uncertain even if closed", () => {
    const companyId = "11111111-1111-1111-1111-111111111111";
    const subscriptionId = "22222222-2222-2222-2222-222222222222";
    const handle = intentHandleForBound("MODIFY_CONTRACTUAL_TERMS", companyId, subscriptionId);
    const mount = shouldMountCompanyCommercialDialog(false, companyId, "MODIFY_CONTRACTUAL_TERMS", handle);
    assert.equal(mount, true);
  });
});