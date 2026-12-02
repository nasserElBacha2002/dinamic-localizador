import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMeasurableDemoSuccess } from "./demo-request-measurement";

describe("isMeasurableDemoSuccess", () => {
  it("acepta solo la entrega real y descarta honeypot, error y timeout", () => {
    assert.equal(isMeasurableDemoSuccess(true, ""), true);
    assert.equal(isMeasurableDemoSuccess(false, ""), false);
    assert.equal(isMeasurableDemoSuccess(false, "https://spam.invalid"), false);
    assert.equal(isMeasurableDemoSuccess(true, "https://spam.invalid"), false);
  });
});
