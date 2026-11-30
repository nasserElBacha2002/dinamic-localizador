import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildUpdateBillingPlanPatch,
  buildUpdateBillingTierPatch,
  publishPriceApiPayloadFromForm,
} from "./commercial-catalog-form";

describe("commercial catalog PATCH payloads", () => {
  it("sends only modified plan fields", () => {
    const initial = {
      displayName: "Plan A",
      description: "Desc",
      marketingBadge: "",
      marketingDrive: "",
      marketingDescription: "",
      marketingFeaturesMultiline: "",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: true,
    };
    const { patch, hasChanges } = buildUpdateBillingPlanPatch(initial, {
      ...initial,
      displayName: "Plan B",
    });
    assert.equal(hasChanges, true);
    assert.deepEqual(patch, { displayName: "Plan B" });
  });

  it("rejects empty plan patch bodies", () => {
    const initial = {
      displayName: "Plan A",
      description: "",
      marketingBadge: "",
      marketingDrive: "",
      marketingDescription: "",
      marketingFeaturesMultiline: "",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: true,
    };
    const result = buildUpdateBillingPlanPatch(initial, initial);
    assert.equal(result.hasChanges, false);
    assert.deepEqual(result.patch, {});
  });

  it("sends marketing fields when edited", () => {
    const initial = {
      displayName: "Plan A",
      description: "",
      marketingBadge: "",
      marketingDrive: "",
      marketingDescription: "",
      marketingFeaturesMultiline: "",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: true,
    };
    const { patch, hasChanges } = buildUpdateBillingPlanPatch(initial, {
      ...initial,
      marketingDrive: "Operación lista para escalar",
      marketingFeaturesMultiline: "Asistencia\nCapacitación",
    });
    assert.equal(hasChanges, true);
    assert.equal(patch.marketingDrive, "Operación lista para escalar");
    assert.deepEqual(patch.marketingFeatures, ["Asistencia", "Capacitación"]);
  });

  it("sends only modified tier fields including seatMax null", () => {
    const initial = {
      tierCode: "T1",
      displayName: "Tier",
      seatMin: 1,
      seatMax: 10,
      unlimitedSeatMax: false,
      sortOrder: 0,
      isActive: true,
    };
    const { patch } = buildUpdateBillingTierPatch(initial, {
      ...initial,
      unlimitedSeatMax: true,
      seatMax: null,
    });
    assert.deepEqual(patch, { seatMax: null });
  });

  it("builds publish price API payload as decimal strings and instants", () => {
    const payload = publishPriceApiPayloadFromForm({
      amount: "199.990000",
      currency: "usd",
      billingPeriod: "YEARLY",
      priceKind: "PROMOTIONAL",
      effectiveFromLocal: "2027-01-01T10:00",
      effectiveToLocal: "",
    });
    assert.equal(payload.amount, "199.990000");
    assert.equal(payload.currency, "USD");
    assert.equal(payload.billingPeriod, "YEARLY");
    assert.equal(payload.priceKind, "PROMOTIONAL");
    assert.match(payload.effectiveFrom, /Z$/);
    assert.equal(payload.effectiveTo, null);
  });
});