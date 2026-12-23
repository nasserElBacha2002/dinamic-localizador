import assert from "node:assert/strict";
import { it } from "node:test";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import { billingPlanPriceRepository } from "../../repositories/billing/billing-plan-price.repository";
import type { BillingPlan, BillingPlanPrice, BillingPlanTier } from "../../types/billing-catalog";
import { billingCatalogService } from "./billing-catalog.service";
import { billingCommercialAdminService } from "./billing-commercial-admin.service";
import { billingNegotiatedContractService } from "./billing-negotiated-contract.service";
import { billingPolicyService } from "./billing-policy.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import type { BillingSubscription, BillingSubscriptionTerm } from "../../types/billing-subscription";

const at = new Date("2026-12-23T12:00:00Z");

it("batches catalog reads while preserving plan, tier and active price order", async (t) => {
  const plans = [{ id: "a" }, { id: "b" }, { id: "empty" }] as BillingPlan[];
  const tiers = [
    { id: "t1", billingPlanId: "b" },
    { id: "t2", billingPlanId: "a" },
    { id: "t3", billingPlanId: "b" },
  ] as BillingPlanTier[];
  const prices = [
    { id: "first", billingPlanTierId: "t1", effectiveFrom: "2026-10-01", effectiveTo: null },
    { id: "expired", billingPlanTierId: "t2", effectiveFrom: "2026-10-01", effectiveTo: at.toISOString() },
    { id: "second", billingPlanTierId: "t1", effectiveFrom: at.toISOString(), effectiveTo: null },
    { id: "future", billingPlanTierId: "t3", effectiveFrom: "2027-01-01", effectiveTo: null },
  ] as BillingPlanPrice[];

  const list = t.mock.method(billingPlanRepository, "list", async () => plans);
  const listTiers = t.mock.method(billingPlanTierRepository, "listByPlanIds", async () => tiers);
  const listPrices = t.mock.method(billingPlanPriceRepository, "listByTierIds", async () => prices);
  assert.deepEqual(await billingCatalogService.getCatalog({ at, activeOnly: true }), [
    { ...plans[0], tiers: [{ ...tiers[1], prices: [] }] },
    { ...plans[1], tiers: [{ ...tiers[0], prices: [prices[0], prices[2]] }, { ...tiers[2], prices: [] }] },
    { ...plans[2], tiers: [] },
  ]);
  assert.deepEqual(list.mock.calls.map((call) => call.arguments), [[{ activeOnly: true }]]);
  assert.deepEqual(listTiers.mock.calls.map((call) => call.arguments), [[["a", "b", "empty"]]]);
  assert.deepEqual(listPrices.mock.calls.map((call) => call.arguments), [[["t1", "t2", "t3"]]]);
});

it("starts independent contract reads even while billing policy is pending", async (t) => {
  const billingPolicy = { isExempt: true } as Awaited<ReturnType<typeof billingPolicyService.getCompanyBillingPolicy>>;
  const policy = Promise.withResolvers<typeof billingPolicy>();
  const subscription = { id: "sub", billingPlanId: "custom" } as BillingSubscription;
  const term = { id: "old-term" } as BillingSubscriptionTerm;
  t.mock.method(billingPolicyService, "getCompanyBillingPolicy", () => policy.promise);
  const list = t.mock.method(billingCommercialAdminService, "listCompanySubscriptions", async () => [subscription]);
  const current = t.mock.method(billingSubscriptionService, "getCurrentSubscription", async () => subscription);
  t.mock.method(billingSubscriptionService, "getCurrentTerms", async () => null);
  t.mock.method(billingSubscriptionService, "listTermsHistory", async () => [term]);
  t.mock.method(billingPlanRepository, "findById", async () => ({ planKind: "CUSTOM" }));

  const result = billingNegotiatedContractService.getCompanyCommercialContracts("company", at);
  policy.resolve(billingPolicy);
  assert.deepEqual(list.mock.calls.map((call) => call.arguments), [["company"]]);
  assert.deepEqual(current.mock.calls.map((call) => call.arguments), [["company", at]]);
  assert.deepEqual(await result, {
    companyId: "company",
    billingPolicy,
    subscriptions: [subscription],
    currentSubscription: subscription,
    currentTerms: null,
    termsHistory: [term],
    catalogComparison: null,
    isCustomPlan: true,
  });
});
