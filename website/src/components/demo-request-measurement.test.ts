import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMeasurableDemoSuccess } from "./demo-request-measurement";

describe("isMeasurableDemoSuccess", () => {
  it("mide solo entregas reales confirmadas por el backend", () => {
    assert.equal(isMeasurableDemoSuccess({ delivered: true, outcome: "delivered" }), true);
    assert.equal(isMeasurableDemoSuccess({ delivered: false, outcome: "spam_rejected" }), false);
    assert.equal(isMeasurableDemoSuccess({ delivered: false }), false);
    assert.equal(isMeasurableDemoSuccess({ delivered: true, outcome: "spam_rejected" }), false);
  });

  it("acepta delivered true legacy sin outcome cuando el backend no envía el campo", () => {
    assert.equal(isMeasurableDemoSuccess({ delivered: true }), true);
  });
});