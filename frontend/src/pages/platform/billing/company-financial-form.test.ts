import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { datetimeLocalToIso, isoToDatetimeLocal } from "../../../utils/dates";
import {
  commercialEffectiveAtNotInFutureIssue,
  financialPaymentEffectiveAtIso,
  monetaryAmountExceedsPendingBalance,
  normalizeFinancialAmountForSubmit,
  validateFinancialPaymentForm,
  validateFinancialReversalForm,
} from "./company-financial-form";
import { formatFinancialAmount } from "./billing-financial-labels";

describe("company-financial-form", () => {
  it("converts Argentina datetime-local to a single commercial instant", () => {
    const local = "2027-01-15T14:30";
    const iso = financialPaymentEffectiveAtIso(local);
    const expected = datetimeLocalToIso(local);
    assert.equal(iso, expected);
    assert.equal(isoToDatetimeLocal(iso), local);
    assert.equal(iso, "2027-01-15T17:30:00.000Z");
  });

  it("rejects payment amount above pending balance using decimal strings", () => {
    assert.equal(monetaryAmountExceedsPendingBalance("100.000001", "100.000000"), true);
    assert.equal(monetaryAmountExceedsPendingBalance("50.000000", "100.000000"), false);
  });

  it("validates payment form before confirmation", () => {
    const errors = validateFinancialPaymentForm({
      amount: "bad",
      pendingBalance: "100.000000",
      effectiveAtLocal: "",
      bankTransferReference: "",
      notes: "",
    });
    assert.ok(errors.amount);
    assert.ok(errors.effectiveAtLocal);
  });

  it("requires reversal reason", () => {
    const errors = validateFinancialReversalForm("   ");
    assert.ok(errors.reversalReason);
  });

  it("rejects future effective dates before confirmation", () => {
    const futureLocal = "2099-01-01T12:00";
    assert.ok(commercialEffectiveAtNotInFutureIssue(futureLocal, Date.parse("2027-01-01T00:00:00.000Z")));
    const errors = validateFinancialPaymentForm({
      amount: "10.000000",
      pendingBalance: "100.000000",
      effectiveAtLocal: futureLocal,
      bankTransferReference: "",
      notes: "",
    });
    assert.ok(errors.effectiveAtLocal);
  });

  it("normalizes monetary amount without truncating valid scale", () => {
    assert.equal(normalizeFinancialAmountForSubmit(" 10.500000 "), "10.500000");
    assert.throws(() => normalizeFinancialAmountForSubmit("10.1234567"));
  });

  it("preserves decimal precision in financial amount display", () => {
    assert.equal(formatFinancialAmount("100.000000", "usd"), "100.000000 USD");
    assert.equal(
      formatFinancialAmount("999999999999.999999", "ARS"),
      "999999999999.999999 ARS",
    );
  });
});