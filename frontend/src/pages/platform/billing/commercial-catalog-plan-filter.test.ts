import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import { filterCommercialCatalogPlans } from "./commercial-catalog-plan-filter";

const basePlan = (overrides: Partial<BillingPlanCatalogEntry>): BillingPlanCatalogEntry => ({
  id: overrides.id ?? "p1",
  planCode: "PLAN",
  displayName: "Plan",
  description: null,
  planKind: "STANDARD",
  sortOrder: 0,
  isActive: true,
  isPublicForNewSubscription: false,
  marketingBadge: null,
  marketingDrive: null,
  marketingDescription: null,
  marketingFeatures: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  tiers: [],
  ...overrides,
});

describe("commercial catalog plan filter", () => {
  const plans = [
    basePlan({ id: "a", isActive: true, isPublicForNewSubscription: true }),
    basePlan({ id: "b", isActive: true, isPublicForNewSubscription: false }),
    basePlan({ id: "c", isActive: false, isPublicForNewSubscription: true }),
    basePlan({ id: "d", isActive: false, isPublicForNewSubscription: false }),
  ];

  it("returns all plans for filter all", () => {
    assert.equal(filterCommercialCatalogPlans(plans, "all").length, 4);
  });

  it("filters active plans only", () => {
    const filtered = filterCommercialCatalogPlans(plans, "active");
    assert.deepEqual(filtered.map((p) => p.id), ["a", "b"]);
  });

  it("filters published plans only", () => {
    const filtered = filterCommercialCatalogPlans(plans, "published");
    assert.deepEqual(filtered.map((p) => p.id), ["a", "c"]);
  });

  it("filters unpublished plans only", () => {
    const filtered = filterCommercialCatalogPlans(plans, "unpublished");
    assert.deepEqual(filtered.map((p) => p.id), ["b", "d"]);
  });
});