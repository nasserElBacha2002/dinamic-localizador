import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFinancialNotificationDeduplicationKey } from "./billing-financial-notification-deduplication";

describe("billing financial notification deduplication", () => {
  it("builds stable 64-char SHA-256 keys independent of scheduled time", () => {
    const keyA = buildFinancialNotificationDeduplicationKey({
      kind: "NEW_OBLIGATION",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "Owner@Example.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
    });
    const keyB = buildFinancialNotificationDeduplicationKey({
      kind: "NEW_OBLIGATION",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "owner@example.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
    });
    assert.equal(keyA, keyB);
    assert.match(keyA, /^[a-f0-9]{64}$/);
  });

  it("differentiates payment movements on the same obligation", () => {
    const partial = buildFinancialNotificationDeduplicationKey({
      kind: "PAYMENT_PARTIAL",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "a@b.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
      billingFinancialTransferMovementId: "00000000-0000-4000-8000-000000000003",
    });
    const reversal = buildFinancialNotificationDeduplicationKey({
      kind: "PAYMENT_REVERSAL",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "a@b.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
      billingFinancialTransferMovementId: "00000000-0000-4000-8000-000000000004",
    });
    assert.notEqual(partial, reversal);
  });

  it("differentiates suspension lifecycle kinds", () => {
    const proximity = buildFinancialNotificationDeduplicationKey({
      kind: "SUSPENSION_PROXIMITY",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "a@b.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
    });
    const applied = buildFinancialNotificationDeduplicationKey({
      kind: "SUSPENSION_APPLIED",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "a@b.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
    });
    assert.notEqual(proximity, applied);
  });
});