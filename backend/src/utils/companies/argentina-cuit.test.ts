import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatCuitDisplay, isValidArgentinaCuit, normalizeArgentinaTaxId } from "./argentina-cuit";

describe("argentina-cuit", () => {
  it("normalizes separators", () => {
    assert.equal(normalizeArgentinaTaxId("20-44159827-1"), "20441598271");
  });

  it("validates check digit", () => {
    assert.equal(isValidArgentinaCuit("20-44159827-1"), true);
    assert.equal(isValidArgentinaCuit("20-44159827-9"), false);
  });

  it("formats display", () => {
    assert.equal(formatCuitDisplay("20441598271"), "20-44159827-1");
  });
});