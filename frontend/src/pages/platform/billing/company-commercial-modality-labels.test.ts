import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatCommercialModality, formatOperationalRestriction } from "./company-commercial-modality-labels";

describe("company-commercial-modality-labels", () => {
  it("traduce modalidades comerciales", () => {
    assert.equal(formatCommercialModality("TRIAL"), "Prueba gratuita");
    assert.equal(formatOperationalRestriction("TRIAL_LIMITS"), "Límites de prueba");
  });
});