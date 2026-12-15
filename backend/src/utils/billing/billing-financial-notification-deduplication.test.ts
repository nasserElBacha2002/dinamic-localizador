import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFinancialNotificationDeduplicationKey } from "./billing-financial-notification-deduplication";

describe("billing financial notification deduplication", () => {
  it("matches Phase 4 hash for non-suspension notifications", () => {
    const key = buildFinancialNotificationDeduplicationKey({
      kind: "NEW_OBLIGATION",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "owner@example.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
    });
    const withIgnoredSuspensionId = buildFinancialNotificationDeduplicationKey({
      kind: "NEW_OBLIGATION",
      companyId: "00000000-0000-4000-8000-000000000001",
      recipientEmail: "Owner@Example.com",
      billingFinancialObligationId: "00000000-0000-4000-8000-000000000002",
      billingFinancialSuspensionId: "11111111-1111-1111-1111-111111111111",
    });
    assert.equal(key, withIgnoredSuspensionId);
    assert.equal(
      key,
      "88ccf00db599abaff258a65f5936687383147531a36996e00e83e30d7b322b13",
    );
  });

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

  it("differentiates suspension episodes for applied notifications", () => {
    const a = buildFinancialNotificationDeduplicationKey({
      kind: "SUSPENSION_APPLIED",
      companyId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      recipientEmail: "a@test.local",
      billingFinancialSuspensionId: "11111111-1111-1111-1111-111111111111",
    });
    const b = buildFinancialNotificationDeduplicationKey({
      kind: "SUSPENSION_APPLIED",
      companyId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      recipientEmail: "a@test.local",
      billingFinancialSuspensionId: "22222222-2222-2222-2222-222222222222",
    });
    assert.notEqual(a, b);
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