import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createBillingPlanSchema,
  updateBillingPlanSchema,
} from "./billing-commercial-catalog.schema";

describe("billing-commercial-catalog.schema marketing POST", () => {
  it("preserves marketing fields on create", () => {
    const parsed = createBillingPlanSchema.parse({
      planCode: "PLAN_X",
      displayName: "Plan X",
      marketingBadge: " Popular ",
      marketingDrive: "Drive",
      marketingDescription: "Description",
      marketingFeatures: ["  Feature A  ", "Feature B"],
      adminRequestKey: "admin-key-123456789",
    });
    assert.equal(parsed.marketingBadge, "Popular");
    assert.equal(parsed.marketingDrive, "Drive");
    assert.equal(parsed.marketingDescription, "Description");
    assert.deepEqual(parsed.marketingFeatures, ["Feature A", "Feature B"]);
  });
});

describe("billing-commercial-catalog.schema marketing PATCH", () => {
  it("preserves absent marketing fields as undefined", () => {
    const parsed = updateBillingPlanSchema.parse({
      displayName: "Plan actualizado",
      adminRequestKey: "admin-key-123456789",
    });
    assert.equal(parsed.marketingBadge, undefined);
    assert.equal(parsed.marketingDrive, undefined);
    assert.equal(parsed.marketingDescription, undefined);
    assert.equal(parsed.marketingFeatures, undefined);
  });

  it("allows explicit null to clear marketing fields", () => {
    const parsed = updateBillingPlanSchema.parse({
      marketingBadge: null,
      adminRequestKey: "admin-key-123456789",
    });
    assert.equal(parsed.marketingBadge, null);
  });
});