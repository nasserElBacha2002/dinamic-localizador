import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  billingFinancialRecurringObligationRuntime,
  billingFinancialRecurringObligationService,
} from "./billing-financial-recurring-obligation.service";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import { billingFinancialObligationService } from "./billing-financial-obligation.service";
import { computeNextRecurringPeriodCandidates } from "../../utils/billing/billing-financial-recurring-obligation-schedule";

const activeSubscription = {
  id: "00000000-0000-4000-8000-000000000101",
  companyId: "00000000-0000-4000-8000-000000000201",
  billingPlanId: "00000000-0000-4000-8000-000000000301",
  billingPlanTierId: null,
  subscriptionStatus: "ACTIVE" as const,
  effectiveFrom: "2030-01-01T00:00:00.000Z",
  effectiveTo: null,
  endedAt: null,
  adminRequestKey: null,
  adminRequestIdempotencyDigest: null,
  createdAt: "2030-01-01T00:00:00.000Z",
  updatedAt: "2030-01-01T00:00:00.000Z",
};

const paidTerm = {
  id: "00000000-0000-4000-8000-000000000401",
  billingSubscriptionId: activeSubscription.id,
  agreedAmount: "100.000000",
  currency: "USD",
  billingPeriod: "MONTHLY" as const,
  priceKind: "FIXED" as const,
  seatMin: 1,
  seatMax: 10,
  billingPlanId: null,
  billingPlanTierId: null,
  billingPlanPriceId: null,
  effectiveFrom: "2030-01-01T00:00:00.000Z",
  effectiveTo: null,
  cancelledAt: null,
  commercialReference: null,
  commercialBenefitKind: null,
  commercialBenefitBaseAmount: null,
  commercialBenefitDiscountPercent: null,
  commercialBenefitDiscountAmount: null,
  commercialBenefitReason: null,
  contractKind: "STANDARD_PAID" as const,
  createdByUserId: null,
  adminRequestKey: null,
  adminRequestIdempotencyDigest: null,
  createdAt: "2030-01-01T00:00:00.000Z",
};

describe("billing financial recurring obligation service", () => {
  it("counts dry-run without calling obligation generation", async () => {
    const referenceNow = new Date("2030-06-01T00:00:00.000Z");
    const candidates = computeNextRecurringPeriodCandidates({
      subscription: activeSubscription,
      terms: [paidTerm],
      latestObligationPeriodEnd: null,
      hasAnyObligation: false,
      resolveTermAt: () => paidTerm,
      referenceNow,
      maxCandidates: 2,
    });
    const expectedDryRuns = candidates.length;

    const originalDryRun = billingFinancialRecurringObligationRuntime.isDryRun;
    const originalBatch = billingFinancialRecurringObligationRuntime.batchSize;
    const originalMax = billingFinancialRecurringObligationRuntime.maxPeriodsPerRun;
    const originalList = billingSubscriptionRepository.listActiveSubscriptionsForRecurringBatch;
    const originalTerms = billingSubscriptionTermRepository.listBySubscriptionId;
    const originalLatest =
      billingFinancialObligationRepository.findLatestContractPeriodEndForSubscription;
    const generateMock = mock.method(
      billingFinancialObligationService,
      "generateFinancialObligation",
      async () => {
        throw new Error("must not generate while dry-run");
      },
    );

    billingFinancialRecurringObligationRuntime.isDryRun = () => true;
    billingFinancialRecurringObligationRuntime.batchSize = () => 10;
    billingFinancialRecurringObligationRuntime.maxPeriodsPerRun = () => 2;
    billingSubscriptionTermRepository.listBySubscriptionId = async () => [paidTerm];
    billingFinancialObligationRepository.findLatestContractPeriodEndForSubscription = async () =>
      null;
    billingSubscriptionRepository.listActiveSubscriptionsForRecurringBatch = async () => [
      activeSubscription,
    ];

    try {
      const counts = await billingFinancialRecurringObligationService.processDueRenewals(referenceNow);
      assert.equal(counts.generated, 0);
      assert.equal(counts.dryRun, expectedDryRuns);
      assert.equal(generateMock.mock.callCount(), 0);
    } finally {
      billingFinancialRecurringObligationRuntime.isDryRun = originalDryRun;
      billingFinancialRecurringObligationRuntime.batchSize = originalBatch;
      billingFinancialRecurringObligationRuntime.maxPeriodsPerRun = originalMax;
      billingSubscriptionRepository.listActiveSubscriptionsForRecurringBatch = originalList;
      billingSubscriptionTermRepository.listBySubscriptionId = originalTerms;
      billingFinancialObligationRepository.findLatestContractPeriodEndForSubscription =
        originalLatest;
      generateMock.mock.restore();
    }
  });
});