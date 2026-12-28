import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PublicCommercialPlanOffering } from "../../types/public-commercial";
import {
  filterPriceOptionsForBankTransfer,
  listVisibleStandardRegistrationPrices,
  resolveSanitizedRegistrationCatalogSelection,
} from "./public-registration-bank-transfer-prices";

const PLAN_ID = "11111111-1111-1111-1111-111111111111";
const TIER_ID = "22222222-2222-2222-2222-222222222222";
const PRICE_USD = "33333333-3333-3333-3333-333333333333";
const PRICE_ARS = "44444444-4444-4444-4444-444444444444";

const plans: PublicCommercialPlanOffering[] = [
  {
    planId: PLAN_ID,
    planKind: "STANDARD",
    sortOrder: 1,
    displayName: "Plan estándar",
    description: null,
    tiers: [
      {
        tierId: TIER_ID,
        sortOrder: 1,
        displayName: "Equipo",
        seatMin: 1,
        seatMax: 50,
        priceOptions: [
          {
            priceId: PRICE_USD,
            amount: "300.000000",
            currency: "USD",
            billingPeriod: "MONTHLY",
            priceKind: "REGULAR",
            promotional: false,
            effectiveTo: null,
          },
          {
            priceId: PRICE_ARS,
            amount: "500000.000000",
            currency: "ARS",
            billingPeriod: "MONTHLY",
            priceKind: "REGULAR",
            promotional: false,
            effectiveTo: null,
          },
        ],
      },
    ],
  },
];

const arsBankOnly = [{ currency: "ARS", holderName: "H", bankName: "B", accountType: "CBU", accountNumber: "1", alias: null, additionalInstructions: null }];

describe("public-registration-bank-transfer-prices", () => {
  it("filters price options to currencies with bank instructions", () => {
    const tier = plans[0].tiers[0];
    const filtered = filterPriceOptionsForBankTransfer(tier.priceOptions, arsBankOnly);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0]?.currency, "ARS");
  });

  it("lists only bank-supported prices when bank transfer mode is on", () => {
    const visible = listVisibleStandardRegistrationPrices(plans, true, arsBankOnly);
    assert.equal(visible.length, 1);
    assert.equal(visible[0]?.priceId, PRICE_ARS);
  });

  it("keeps all catalog prices when not in bank transfer mode", () => {
    const visible = listVisibleStandardRegistrationPrices(plans, false, arsBankOnly);
    assert.equal(visible.length, 2);
  });

  it("sanitizes unsupported USD priceId to the sole ARS option", () => {
    const resolved = resolveSanitizedRegistrationCatalogSelection(
      plans,
      { planId: PLAN_ID, tierId: TIER_ID, priceId: PRICE_USD },
      true,
      arsBankOnly,
    );
    assert.deepEqual(resolved, { planId: PLAN_ID, tierId: TIER_ID, priceId: PRICE_ARS });
  });

  it("auto-selects when a single visible price remains and selection is empty", () => {
    const resolved = resolveSanitizedRegistrationCatalogSelection(
      plans,
      { planId: "", tierId: "", priceId: "" },
      true,
      arsBankOnly,
    );
    assert.deepEqual(resolved, { planId: PLAN_ID, tierId: TIER_ID, priceId: PRICE_ARS });
  });
});