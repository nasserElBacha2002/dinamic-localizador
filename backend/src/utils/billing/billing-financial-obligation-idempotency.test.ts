import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildTestFinancialObligation } from "../../test-helpers/billing-financial-obligation-fixture";
import {
  obligationMatchesFingerprint,
  resolveRequestedSettlementCurrencyForReplay,
  settlementCurrencyMatchesReplayRequest,
  type FinancialObligationGenerationFingerprint,
} from "./billing-financial-obligation-idempotency";

describe("billing-financial-obligation-idempotency FX", () => {
  const baseIdentity = {
    companyId: "22222222-2222-2222-2222-222222222222",
    billingSubscriptionId: "33333333-3333-3333-3333-333333333333",
    billingSubscriptionTermId: "44444444-4444-4444-4444-444444444444",
    contractPeriodStart: "2030-01-01T00:00:00.000Z",
    contractPeriodEnd: "2030-02-01T00:00:00.000Z",
    dueAt: "2030-01-20T00:00:00.000Z",
  };

  it("matches fingerprint including settlement and fx quote id", () => {
    const obligation = buildTestFinancialObligation({
      snapshotAgreedAmount: "300.000000",
      snapshotCurrency: "USD",
      settlementAgreedAmount: "450000.000000",
      settlementCurrency: "ARS",
      fxQuoteId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    });
    const fingerprint: FinancialObligationGenerationFingerprint = {
      ...baseIdentity,
      snapshotAgreedAmount: "300.000000",
      snapshotCurrency: "USD",
      settlementAgreedAmount: "450000.000000",
      settlementCurrency: "ARS",
      fxQuoteId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    };
    assert.equal(obligationMatchesFingerprint(obligation, fingerprint), true);
  });

  it("defaults replay settlement to persisted obligation when omitted", () => {
    const obligation = buildTestFinancialObligation({
      settlementCurrency: "ARS",
      snapshotCurrency: "USD",
    });
    assert.equal(resolveRequestedSettlementCurrencyForReplay(undefined, obligation), "ARS");
  });

  it("rejects incompatible settlement currency on replay request", () => {
    const obligation = buildTestFinancialObligation({
      settlementCurrency: "ARS",
      snapshotCurrency: "USD",
    });
    assert.equal(settlementCurrencyMatchesReplayRequest(obligation, "ARS"), true);
    assert.equal(settlementCurrencyMatchesReplayRequest(obligation, "USD"), false);
  });

  it("rejects fingerprint when settlement differs", () => {
    const obligation = buildTestFinancialObligation({
      settlementAgreedAmount: "450000.000000",
      settlementCurrency: "ARS",
      fxQuoteId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    });
    const fingerprint: FinancialObligationGenerationFingerprint = {
      ...baseIdentity,
      snapshotAgreedAmount: "300.000000",
      snapshotCurrency: "USD",
      settlementAgreedAmount: "451000.000000",
      settlementCurrency: "ARS",
      fxQuoteId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    };
    assert.equal(obligationMatchesFingerprint(obligation, fingerprint), false);
  });
});