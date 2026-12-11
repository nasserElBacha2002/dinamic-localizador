import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  boundFinancialPaymentBody,
  boundFinancialReversalBody,
  boundFinancialCompanyMatchesScope,
  parseFinancialPaymentResource,
  parseFinancialReversalResource,
} from "./company-financial-bound-retry";

describe("company-financial-bound-retry", () => {
  it("rebuilds payment body from bound payload with exact utc and currency", () => {
    const bound = {
      operation: "REGISTER_FINANCIAL_PAYMENT" as const,
      resourceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      adminRequestKey: "pay-key-12345678",
      payload: {
        amount: "55.000000",
        currency: "USD",
        effectiveAtUtc: "2027-01-10T17:30:00.000Z",
        bankTransferReference: "TRX-1",
        notes: null,
      },
    };
    const body = boundFinancialPaymentBody(bound, bound.adminRequestKey);
    assert.deepEqual(body, {
      amount: "55.000000",
      currency: "USD",
      effectiveAt: "2027-01-10T17:30:00.000Z",
      bankTransferReference: "TRX-1",
      notes: null,
      idempotencyKey: "pay-key-12345678",
    });
    assert.deepEqual(parseFinancialPaymentResource(bound.resourceId), {
      companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      obligationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    });
  });

  it("rebuilds reversal body with the same idempotency key and reason on retry", () => {
    const bound = {
      operation: "REGISTER_FINANCIAL_REVERSAL" as const,
      resourceId:
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      adminRequestKey: "rev-key-abcdef12",
      payload: { reversalReason: "  Duplicado bancario  " },
    };
    const body = boundFinancialReversalBody(bound, bound.adminRequestKey);
    assert.deepEqual(body, {
      reversalReason: "Duplicado bancario",
      idempotencyKey: "rev-key-abcdef12",
    });
    assert.deepEqual(parseFinancialReversalResource(bound.resourceId), {
      companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      obligationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      paymentMovementId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    });
  });

  it("allows global list scope when no company filter is selected", () => {
    const bound = {
      operation: "REGISTER_FINANCIAL_PAYMENT" as const,
      resourceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      adminRequestKey: "pay-key-12345678",
      payload: {},
    };
    assert.equal(boundFinancialCompanyMatchesScope(bound, null), true);
    assert.equal(
      boundFinancialCompanyMatchesScope(bound, "cccccccc-cccc-4ccc-8ccc-cccccccccccc"),
      false,
    );
  });
});