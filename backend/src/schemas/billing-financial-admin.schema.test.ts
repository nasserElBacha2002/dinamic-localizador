import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  listFinancialObligationsQuerySchema,
  registerFinancialPaymentSchema,
  registerFinancialReversalSchema,
} from "./billing-financial-admin.schema";

describe("billing financial admin schema", () => {
  it("accepts valid list query filters", () => {
    const parsed = listFinancialObligationsQuerySchema.parse({
      companyId: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
      currency: "USD",
      status: "OVERDUE",
      limit: 50,
      offset: 0,
    });
    assert.equal(parsed.status, "OVERDUE");
  });

  it("rejects invalid payment payloads", () => {
    assert.throws(() =>
      registerFinancialPaymentSchema.parse({
        amount: "x",
        currency: "US",
        effectiveAt: "2027-01-01T00:00:00.000Z",
        idempotencyKey: "short",
      }),
    );
  });

  it("requires reversal reason", () => {
    assert.throws(() =>
      registerFinancialReversalSchema.parse({
        reversalReason: "",
        idempotencyKey: "rev-key-12345678",
      }),
    );
  });

  it("rejects extra actor fields on payment payload", () => {
    assert.throws(() =>
      registerFinancialPaymentSchema.parse({
        amount: "10.000000",
        currency: "USD",
        effectiveAt: "2027-01-10T00:00:00.000Z",
        idempotencyKey: "pay-key-12345678",
        recordedByUserId: "00000000-0000-4000-8000-000000000099",
      }),
    );
  });

  it("rejects invalid due date query range", () => {
    assert.throws(() =>
      listFinancialObligationsQuerySchema.parse({
        dueAtFrom: "2027-02-01T00:00:00.000Z",
        dueAtTo: "2027-01-01T00:00:00.000Z",
      }),
    );
  });
});