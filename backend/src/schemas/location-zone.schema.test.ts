import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listLocationZonesQuerySchema } from "./location-zone.schema";

describe("listLocationZonesQuerySchema (DIN-597)", () => {
  it("accepts view=options and preserves includeInactive default", () => {
    const result = listLocationZonesQuerySchema.safeParse({ view: "options" });
    assert.equal(result.success, true);
    if (!result.success) {
      return;
    }
    assert.equal(result.data.view, "options");
    assert.equal(result.data.includeInactive, false);
  });

  it("rejects unknown view values", () => {
    const result = listLocationZonesQuerySchema.safeParse({ view: "full" });
    assert.equal(result.success, false);
  });

  it("parses includeInactive=true with view=options", () => {
    const result = listLocationZonesQuerySchema.safeParse({
      includeInactive: "true",
      view: "options",
    });
    assert.equal(result.success, true);
    if (!result.success) {
      return;
    }
    assert.equal(result.data.includeInactive, true);
    assert.equal(result.data.view, "options");
  });
});