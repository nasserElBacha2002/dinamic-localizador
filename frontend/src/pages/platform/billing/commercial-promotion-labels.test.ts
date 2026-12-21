import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatPromotionStatus, promotionStatusTone } from "./commercial-promotion-labels";

describe("commercial-promotion-labels", () => {
  it("formats promotion statuses in Spanish", () => {
    assert.equal(formatPromotionStatus("DRAFT"), "Borrador");
    assert.equal(formatPromotionStatus("AWAITING_ACCEPTANCE"), "Aceptación pendiente");
  });

  it("assigns tones for known statuses", () => {
    assert.equal(promotionStatusTone("ACTIVE"), "success");
    assert.equal(promotionStatusTone("PAUSED"), "neutral");
  });
});