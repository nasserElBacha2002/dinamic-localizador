import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BILLING_TRIAL_PLAN_CODE,
  defaultTrialDurationDays,
  defaultTrialLocationMax,
  defaultTrialSeatMax,
  defaultTrialWhatsappDailyTurns,
} from "../../constants/billing-trial";
import type { BillingPlanCatalogEntry } from "../../types/billing-catalog";
import { buildPublicCommercialCatalog } from "./public-commercial-catalog";

const basePlan = (overrides: Partial<BillingPlanCatalogEntry>): BillingPlanCatalogEntry => ({
  id: "plan-1",
  planCode: "LAUNCH",
  displayName: "Plan Lanzamiento",
  description: "Desc",
  planKind: "STANDARD",
  sortOrder: 1,
  isActive: true,
  isPublicForNewSubscription: true,
  marketingBadge: null,
  marketingDrive: null,
  marketingDescription: null,
  marketingFeatures: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  tiers: [],
  ...overrides,
});

const tierWithPrice = (planId: string, tierId: string, sortOrder: number) => ({
  id: tierId,
  billingPlanId: planId,
  tierCode: "T1",
  displayName: "Hasta 100",
  seatMin: 1,
  seatMax: 100,
  sortOrder,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  prices: [
    {
      id: `price-${tierId}`,
      billingPlanTierId: tierId,
      amount: "300.000000",
      currency: "USD",
      billingPeriod: "MONTHLY" as const,
      priceKind: "REGULAR" as const,
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      effectiveTo: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  ],
});

describe("buildPublicCommercialCatalog", () => {
  const at = new Date("2026-06-15T12:00:00.000Z");

  it("includes CUSTOM public plans without tiers and STANDARD with active prices", () => {
    const catalog = buildPublicCommercialCatalog(
      [
        basePlan({
          id: "standard-1",
          planKind: "STANDARD",
          sortOrder: 20,
          displayName: "Estándar",
          tiers: [tierWithPrice("standard-1", "t1", 1)],
        }),
        basePlan({
          id: "custom-1",
          planKind: "CUSTOM",
          sortOrder: 10,
          displayName: "Personalizado",
          tiers: [],
        }),
        basePlan({ isPublicForNewSubscription: false, id: "p2" }),
      ],
      at,
    );
    assert.equal(catalog.plans.length, 2);
    assert.equal(catalog.plans[0]?.planId, "custom-1");
    assert.equal(catalog.plans[0]?.planKind, "CUSTOM");
    assert.equal(catalog.plans[0]?.tiers.length, 0);
    assert.equal(catalog.plans[1]?.planId, "standard-1");
    assert.equal(catalog.plans[1]?.planKind, "STANDARD");
  });

  it("excludes inactive tiers and tiers without active prices", () => {
    const catalog = buildPublicCommercialCatalog(
      [
        basePlan({
          tiers: [
            {
              id: "t-off",
              billingPlanId: "plan-1",
              tierCode: "OFF",
              displayName: "Inactivo",
              seatMin: 1,
              seatMax: 10,
              sortOrder: 1,
              isActive: false,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
              prices: [],
            },
            {
              id: "t-future",
              billingPlanId: "plan-1",
              tierCode: "FUT",
              displayName: "Futuro",
              seatMin: 1,
              seatMax: 50,
              sortOrder: 2,
              isActive: true,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
              prices: [
                {
                  id: "price-f",
                  billingPlanTierId: "t-future",
                  amount: "99.000000",
                  currency: "USD",
                  billingPeriod: "MONTHLY",
                  priceKind: "REGULAR",
                  effectiveFrom: "2027-01-01T00:00:00.000Z",
                  effectiveTo: null,
                  createdAt: "2026-01-01T00:00:00.000Z",
                },
              ],
            },
          ],
        }),
      ],
      at,
    );
    assert.equal(catalog.plans.length, 0);
  });

  it("lists multiple tiers with active prices ordered by sortOrder", () => {
    const catalog = buildPublicCommercialCatalog(
      [
        basePlan({
          id: "std-multi",
          tiers: [
            tierWithPrice("std-multi", "t-b", 20),
            { ...tierWithPrice("std-multi", "t-a", 10), displayName: "Básico", seatMax: 50 },
            {
              id: "t-no-price",
              billingPlanId: "std-multi",
              tierCode: "NP",
              displayName: "Sin precio",
              seatMin: 1,
              seatMax: 5,
              sortOrder: 5,
              isActive: true,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
              prices: [],
            },
          ],
        }),
      ],
      at,
    );
    assert.equal(catalog.plans.length, 1);
    assert.equal(catalog.plans[0]?.tiers.length, 2);
    assert.equal(catalog.plans[0]?.tiers[0]?.tierId, "t-a");
    assert.equal(catalog.plans[0]?.tiers[1]?.tierId, "t-b");
  });

  it("exposes structured marketing fields on public plan offerings", () => {
    const catalog = buildPublicCommercialCatalog(
      [
        basePlan({
          id: "std-marketing",
          marketingBadge: "Más popular",
          marketingDrive: "Operación guiada desde el día uno",
          marketingDescription: "Para equipos en crecimiento",
          marketingFeatures: ["Asistencia", "Capacitación"],
          tiers: [tierWithPrice("std-marketing", "t1", 1)],
        }),
      ],
      at,
    );
    assert.equal(catalog.plans.length, 1);
    const plan = catalog.plans[0];
    assert.equal(plan?.marketingBadge, "Más popular");
    assert.equal(plan?.marketingDrive, "Operación guiada desde el día uno");
    assert.equal(plan?.marketingDescription, "Para equipos en crecimiento");
    assert.deepEqual(plan?.marketingFeatures, ["Asistencia", "Capacitación"]);
    assert.equal(plan?.offerKind, "STANDARD");
    assert.equal(plan?.trialLimits, null);
  });

  it("publishes the existing trial plan with effective limits and no extra trial product", () => {
    const catalog = buildPublicCommercialCatalog(
      [
        basePlan({
          id: "trial-1",
          planCode: BILLING_TRIAL_PLAN_CODE,
          displayName: "Prueba gratuita",
          planKind: "STANDARD",
          sortOrder: 10,
          tiers: [tierWithPrice("trial-1", "trial-tier", 0)],
        }),
        basePlan({
          id: "custom-1",
          planCode: "PLAN_A_MEDIDA",
          planKind: "CUSTOM",
          displayName: "Plan a medida",
          sortOrder: 20,
          tiers: [],
        }),
      ],
      at,
      { trialRegistrationAvailable: false },
    );
    assert.equal(catalog.plans.length, 2);
    assert.deepEqual(
      catalog.plans.map((plan) => plan.offerKind),
      ["TRIAL", "CUSTOM"],
    );
    assert.equal(catalog.plans[0]?.trialLimits?.durationDays, defaultTrialDurationDays());
    assert.equal(catalog.plans[0]?.trialLimits?.seatMax, defaultTrialSeatMax());
    assert.equal(catalog.plans[0]?.trialLimits?.locationMax, defaultTrialLocationMax());
    assert.equal(catalog.plans[0]?.trialLimits?.whatsappDailyTurns, defaultTrialWhatsappDailyTurns());
    assert.equal(catalog.plans[0]?.trialLimits?.requiresPaymentMethod, false);
    assert.equal(catalog.plans[0]?.trialLimits?.registrationAvailable, false);
    assert.equal(catalog.plans[1]?.trialLimits, null);
    assert.equal(catalog.plans[1]?.tiers.length, 0);
  });
});