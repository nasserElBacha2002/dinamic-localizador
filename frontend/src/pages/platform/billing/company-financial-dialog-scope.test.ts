import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBillingAdminRequestIntent } from "../../../utils/billing-commercial-admin-request-key";
import { financialPaymentResourceId } from "./company-financial-bound-mutation";
import {
  financialUncertainBound,
  shouldMountFinancialDialog,
} from "./company-financial-dialog-scope";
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

describe("company financial dialog scope", () => {
  it("mounts payment dialog while uncertain even if closed", () => {
    const companyId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const obligationId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    const intent = intentHandle();
    intent.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(companyId, obligationId),
      payload: { amount: "10.000000" },
    });
    intent.markUncertain();
    assert.ok(
      shouldMountFinancialDialog(false, companyId, "REGISTER_FINANCIAL_PAYMENT", intent),
    );
    assert.equal(financialUncertainBound(companyId, intent, "REGISTER_FINANCIAL_PAYMENT")?.resourceId,
      financialPaymentResourceId(companyId, obligationId),
    );
  });

  it("mounts uncertain payment dialog without a selected company filter", () => {
    const companyId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const intent = intentHandle();
    intent.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(companyId, "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
      payload: { amount: "10.000000" },
    });
    intent.markUncertain();
    assert.ok(
      shouldMountFinancialDialog(false, null, "REGISTER_FINANCIAL_PAYMENT", intent),
    );
    assert.ok(financialUncertainBound(null, intent, "REGISTER_FINANCIAL_PAYMENT"));
  });

  it("hides uncertain bound when the session is not a platform admin", () => {
    const companyId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const intent = intentHandle();
    intent.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(companyId, "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
      payload: { amount: "10.000000" },
    });
    intent.markUncertain();
    assert.equal(
      financialUncertainBound(companyId, intent, "REGISTER_FINANCIAL_PAYMENT", {
        userId: "user-1",
        isPlatformAdmin: false,
      }),
      null,
    );
  });

  it("does not expose uncertain bound for another company", () => {
    const companyA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const companyB = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    const intent = intentHandle();
    intent.beginIntent({
      operation: "REGISTER_FINANCIAL_PAYMENT",
      resourceId: financialPaymentResourceId(companyA, "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"),
      payload: { amount: "10.000000" },
    });
    intent.markUncertain();
    assert.equal(financialUncertainBound(companyB, intent, "REGISTER_FINANCIAL_PAYMENT"), null);
  });
});