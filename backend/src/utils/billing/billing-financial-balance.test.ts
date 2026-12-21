import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aggregateMovementTotals,
  BillingFinancialInconsistencyError,
  deriveBillingFinancialObligationBalance,
  deriveBillingFinancialObligationStatus,
} from "./billing-financial-balance";
import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import { buildTestFinancialObligation } from "../../test-helpers/billing-financial-obligation-fixture";
import { addFinancialAggregateDecimal } from "./billing-financial-aggregate-arithmetic";
import { addDecimal18_6, decimal18_6Equal } from "./commercial-benefit-decimal";
import { AppError } from "../../errors/app-error";

const obligation = (overrides?: Partial<BillingFinancialObligation>): BillingFinancialObligation =>
  buildTestFinancialObligation(overrides);

const movement = (
  partial: Partial<BillingFinancialTransferMovement> & Pick<BillingFinancialTransferMovement, "movementKind" | "amount">,
): BillingFinancialTransferMovement => ({
  id: partial.id ?? "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  companyId: "22222222-2222-2222-2222-222222222222",
  billingFinancialObligationId: "11111111-1111-1111-1111-111111111111",
  currency: "USD",
  effectiveAt: "2030-01-05T00:00:00.000Z",
  bankTransferReference: null,
  notes: null,
  idempotencyKey: "key-1",
  reversedMovementId: null,
  reversalReason: null,
  recordedByUserId: "55555555-5555-5555-5555-555555555555",
  createdAt: "2030-01-05T00:00:00.000Z",
  ...partial,
});

describe("billing financial balance", () => {
  it("uses settlement amount and currency when contract differs", () => {
    const balance = deriveBillingFinancialObligationBalance({
      obligation: obligation({
        snapshotAgreedAmount: "300.000000",
        snapshotCurrency: "USD",
        settlementAgreedAmount: "450000.000000",
        settlementCurrency: "ARS",
      }),
      movements: [],
      referenceNow: new Date("2030-01-10T00:00:00.000Z"),
    });
    assert.equal(balance.currency, "ARS");
    assert.equal(decimal18_6Equal(balance.originalAmount, "450000.000000"), true);
  });
  it("derives PENDING, PARTIAL, PAID and OVERDUE states", () => {
    const dueAt = new Date("2030-01-20T00:00:00.000Z");
    assert.equal(
      deriveBillingFinancialObligationStatus({
        originalAmount: "100",
        pendingBalance: "100",
        netPaidAmount: "0",
        dueAt,
        referenceNow: new Date("2030-01-10T00:00:00.000Z"),
      }).status,
      "PENDING",
    );
    assert.equal(
      deriveBillingFinancialObligationStatus({
        originalAmount: "100",
        pendingBalance: "40",
        netPaidAmount: "60",
        dueAt,
        referenceNow: new Date("2030-01-10T00:00:00.000Z"),
      }).status,
      "PARTIAL",
    );
    assert.equal(
      deriveBillingFinancialObligationStatus({
        originalAmount: "100",
        pendingBalance: "0",
        netPaidAmount: "100",
        dueAt,
        referenceNow: new Date("2030-01-25T00:00:00.000Z"),
      }).status,
      "PAID",
    );
    const overdue = deriveBillingFinancialObligationStatus({
      originalAmount: "100",
      pendingBalance: "25",
      netPaidAmount: "75",
      dueAt,
      referenceNow: new Date("2030-01-21T00:00:00.000Z"),
    });
    assert.equal(overdue.status, "OVERDUE");
    assert.equal(overdue.isOverdue, true);
  });

  it("aggregates payments and full reversals into net paid", () => {
    const totals = aggregateMovementTotals([
      movement({ movementKind: "PAYMENT", amount: "60.000000", idempotencyKey: "p1" }),
      movement({
        movementKind: "PAYMENT",
        amount: "40.000000",
        idempotencyKey: "p2",
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      }),
      movement({
        movementKind: "REVERSAL",
        amount: "60.000000",
        idempotencyKey: "r1",
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        reversedMovementId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      }),
    ]);
    assert.equal(decimal18_6Equal(totals.netPaidAmount, "40.000000"), true);
  });

  it("throws when reversals exceed payments", () => {
    assert.throws(
      () =>
        aggregateMovementTotals([
          movement({ movementKind: "PAYMENT", amount: "10.000000" }),
          movement({
            movementKind: "REVERSAL",
            amount: "15.000000",
            idempotencyKey: "r2",
            id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
            reversedMovementId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          }),
        ]),
      BillingFinancialInconsistencyError,
    );
  });

  it("throws when net paid exceeds obligation", () => {
    assert.throws(
      () =>
        deriveBillingFinancialObligationBalance({
          obligation: obligation(),
          movements: [
            movement({ movementKind: "PAYMENT", amount: "110.000000" }),
          ],
          referenceNow: new Date("2030-01-15T00:00:00.000Z"),
        }),
      BillingFinancialInconsistencyError,
    );
  });

  it("sums DECIMAL(18,6) caps in derived summaries without overflow", () => {
    const maxAmount = "999999999999.999999";
    assert.throws(
      () => addDecimal18_6(maxAmount, maxAmount),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_AMOUNT_OUT_OF_RANGE",
    );
    assert.equal(addFinancialAggregateDecimal(maxAmount, maxAmount), "1999999999999.999998");
  });

  it("accumulates payment history above one DECIMAL(18,6) column without losing precision", () => {
    const totals = aggregateMovementTotals([
      movement({ movementKind: "PAYMENT", amount: "800000000000.000000", idempotencyKey: "p1" }),
      movement({
        movementKind: "REVERSAL",
        amount: "800000000000.000000",
        idempotencyKey: "r1",
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        reversedMovementId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      }),
      movement({
        movementKind: "PAYMENT",
        amount: "800000000000.000000",
        idempotencyKey: "p2",
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
      }),
    ]);
    assert.equal(totals.totalPayments, "1600000000000");
    assert.equal(totals.netPaidAmount, "800000000000");
  });

  it("reopens pending balance after a reversal", () => {
    const balance = deriveBillingFinancialObligationBalance({
      obligation: obligation(),
      movements: [
        movement({ movementKind: "PAYMENT", amount: "100.000000" }),
        movement({
          movementKind: "REVERSAL",
          amount: "100.000000",
          idempotencyKey: "rev",
          id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
          reversedMovementId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        }),
      ],
      referenceNow: new Date("2030-01-15T00:00:00.000Z"),
    });
    assert.equal(balance.status, "PENDING");
    assert.equal(decimal18_6Equal(balance.pendingBalance, "100.000000"), true);
  });
});