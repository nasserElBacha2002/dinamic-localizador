import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { convertContractAmountWithFxRate } from "./billing-fx-monetary-conversion";
import { decimal18_6Equal } from "./commercial-benefit-decimal";

describe("billing-fx-monetary-conversion", () => {
  it("converts USD 300 × ARS 1500 to ARS 450000 with half-up cents", () => {
    const result = convertContractAmountWithFxRate({
      contractAmount: "300.000000",
      rate: "1500",
      settlementCurrency: "ARS",
      roundingPolicy: "HALF_UP_2DP_ARS",
    });
    assert.equal(decimal18_6Equal(result, "450000.000000"), true);
  });

  it("rounds half-up at cent boundary", () => {
    const result = convertContractAmountWithFxRate({
      contractAmount: "1.000000",
      rate: "1.005",
      settlementCurrency: "ARS",
      roundingPolicy: "HALF_UP_2DP_ARS",
    });
    assert.equal(decimal18_6Equal(result, "1.010000"), true);
  });

  it("supports multi-decimal rates without floating point", () => {
    const result = convertContractAmountWithFxRate({
      contractAmount: "10.000000",
      rate: "1234.56789012",
      settlementCurrency: "ARS",
      roundingPolicy: "HALF_UP_2DP_ARS",
    });
    assert.equal(decimal18_6Equal(result, "12345.680000"), true);
  });

  it("preserves 18_6 when policy is PRESERVE_18_6", () => {
    const result = convertContractAmountWithFxRate({
      contractAmount: "10.500000",
      rate: "2.5",
      settlementCurrency: "EUR",
      roundingPolicy: "PRESERVE_18_6",
    });
    assert.equal(decimal18_6Equal(result, "26.250000"), true);
  });
});