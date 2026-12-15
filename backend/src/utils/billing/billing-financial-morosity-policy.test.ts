import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";
import {
  evaluateCompanyMorosity,
  evaluateObligationMorosity,
  isZeroDecimal,
} from "./billing-financial-morosity-policy";
import { startOfBillingDayInArgentina } from "./billing-financial-notification-temporal-policy";

const obligation = (overrides?: Partial<BillingFinancialObligation>): BillingFinancialObligation => ({
  id: "11111111-1111-1111-1111-111111111111",
  companyId: "22222222-2222-2222-2222-222222222222",
  billingSubscriptionId: "33333333-3333-3333-3333-333333333333",
  billingSubscriptionTermId: "44444444-4444-4444-4444-444444444444",
  contractPeriodStart: "2030-01-01T00:00:00.000Z",
  contractPeriodEnd: "2030-02-01T00:00:00.000Z",
  snapshotAgreedAmount: "100.000000",
  snapshotCurrency: "USD",
  dueAt: "2030-01-10T12:00:00.000Z",
  createdByUserId: null,
  createdAt: "2030-01-01T00:00:00.000Z",
  ...overrides,
});

describe("billing financial morosity policy", () => {
  it("treats zero decimals consistently", () => {
    assert.equal(isZeroDecimal("0"), true);
    assert.equal(isZeroDecimal("0.000000"), true);
    assert.equal(isZeroDecimal("1.000000"), false);
  });

  it("is not eligible before grace ends", () => {
    const evaluation = evaluateObligationMorosity({
      obligation: obligation(),
      movements: [],
      referenceNow: startOfBillingDayInArgentina(new Date("2030-01-12T15:00:00.000Z")),
      graceDays: 5,
      proximityLeadDays: 1,
    });
    assert.equal(evaluation.kind, "none");
  });

  it("marks eligible the day after grace window", () => {
    const evaluation = evaluateObligationMorosity({
      obligation: obligation(),
      movements: [],
      referenceNow: startOfBillingDayInArgentina(new Date("2030-01-16T12:00:00.000Z")),
      graceDays: 5,
      proximityLeadDays: 1,
    });
    assert.equal(evaluation.kind, "eligible");
  });

  it("marks proximity inside lead window before suspension", () => {
    const evaluation = evaluateObligationMorosity({
      obligation: obligation(),
      movements: [],
      referenceNow: startOfBillingDayInArgentina(new Date("2030-01-14T12:00:00.000Z")),
      graceDays: 5,
      proximityLeadDays: 1,
    });
    assert.equal(evaluation.kind, "proximity");
  });

  it("returns none when obligation is paid", () => {
    const payment: BillingFinancialTransferMovement = {
      id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      companyId: obligation().companyId,
      billingFinancialObligationId: obligation().id,
      movementKind: "PAYMENT",
      amount: "100.000000",
      currency: "USD",
      effectiveAt: "2030-01-11T00:00:00.000Z",
      bankTransferReference: null,
      notes: null,
      idempotencyKey: "pay-1",
      reversedMovementId: null,
      reversalReason: null,
      recordedByUserId: "55555555-5555-5555-5555-555555555555",
      createdAt: "2030-01-11T00:00:00.000Z",
    };
    const evaluation = evaluateObligationMorosity({
      obligation: obligation(),
      movements: [payment],
      referenceNow: startOfBillingDayInArgentina(new Date("2030-01-20T00:00:00.000Z")),
      graceDays: 5,
      proximityLeadDays: 1,
    });
    assert.equal(evaluation.kind, "none");
  });

  it("flags evaluation_error on inconsistent movements", () => {
    const evaluation = evaluateObligationMorosity({
      obligation: obligation(),
      movements: [
        {
          id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          companyId: obligation().companyId,
          billingFinancialObligationId: obligation().id,
          movementKind: "REVERSAL",
          amount: "200.000000",
          currency: "USD",
          effectiveAt: "2030-01-11T00:00:00.000Z",
          bankTransferReference: null,
          notes: null,
          idempotencyKey: "rev-1",
          reversedMovementId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          reversalReason: "test",
          recordedByUserId: "55555555-5555-5555-5555-555555555555",
          createdAt: "2030-01-11T00:00:00.000Z",
        },
      ],
      referenceNow: new Date("2030-01-20T00:00:00.000Z"),
      graceDays: 5,
      proximityLeadDays: 1,
    });
    assert.equal(evaluation.kind, "evaluation_error");
  });

  it("aggregates eligible obligations at company level", () => {
    const second = obligation({
      id: "99999999-9999-9999-9999-999999999999",
      dueAt: "2030-01-05T12:00:00.000Z",
    });
    const result = evaluateCompanyMorosity({
      scopes: [
        { obligation: obligation(), movements: [] },
        { obligation: second, movements: [] },
      ],
      referenceNow: startOfBillingDayInArgentina(new Date("2030-01-20T00:00:00.000Z")),
      graceDays: 5,
      proximityLeadDays: 1,
    });
    assert.equal(result.hasEvaluationError, false);
    assert.equal(result.eligible.length, 2);
  });
});