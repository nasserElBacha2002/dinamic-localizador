import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import { tryReplayPaidTrialConversion } from "./trial-paid-conversion-idempotency";

describe("tryReplayPaidTrialConversion", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("returns false when subscription exists without contractual term for identity", async () => {
    mock.method(billingSubscriptionTermRepository, "findLatestByCompanyAdminRequestKey", async () => null);
    mock.method(billingSubscriptionRepository, "findByCompanyAdminRequestKey", async () => ({
      id: "sub-orphan",
      billingPlanId: "plan-paid",
      billingPlanTierId: "tier-1",
    } as never));

    const replayed = await tryReplayPaidTrialConversion({
      companyId: "company-1",
      adminRequestKey: "admin-key-12345678",
      trialBillingPlanId: "plan-trial",
      contractKind: "STANDARD_PAID",
      paidTerms: {
        billingPlanId: "plan-paid",
        billingPlanTierId: "tier-1",
        agreedAmount: "100.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 10,
      },
    });
    assert.equal(replayed, false);
  });
});