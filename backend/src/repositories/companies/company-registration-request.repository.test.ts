import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseSqlServerDecimal18_6,
  quantizeToSqlDecimal18_6,
} from "../../utils/billing/commercial-benefit-decimal";

describe("company registration agreed amount decimal precision", () => {
  it("preserves values near DECIMAL(18,6) maximum when read as SQL text", () => {
    const max = "999999999999.999999";
    const quantized = quantizeToSqlDecimal18_6(max);
    const roundTrip = parseSqlServerDecimal18_6(quantized);
    assert.equal(roundTrip, "999999999999.999999");
  });

  it("normalizes trailing fractional zeros without losing scale intent", () => {
    const value = "300.000000";
    assert.equal(parseSqlServerDecimal18_6(value), quantizeToSqlDecimal18_6(value));
  });
});