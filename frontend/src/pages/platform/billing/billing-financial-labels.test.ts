import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { financialStatusTone, formatFinancialAmount, formatFinancialStatus } from "./billing-financial-labels";

describe("billing-financial-labels", () => {
  it("formats financial statuses in Spanish", () => {
    assert.equal(formatFinancialStatus("OVERDUE"), "Vencida");
    assert.equal(formatFinancialStatus("PAID"), "Pagada");
  });

  it("maps status tones", () => {
    assert.equal(financialStatusTone("PAID"), "success");
    assert.equal(financialStatusTone("OVERDUE"), "danger");
  });

  it("formats large monetary totals without losing DECIMAL(18,6) scale", () => {
    const row = "999999999999.999999";
    const accumulated = "1000000000000.000001";
    assert.equal(formatFinancialAmount(row, "ARS"), "999999999999.999999 ARS");
    assert.equal(formatFinancialAmount(accumulated, "USD"), "1000000000000.000001 USD");
  });
});