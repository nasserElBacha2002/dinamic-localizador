import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialTransferMovementRepository } from "../../repositories/billing/billing-financial-transfer-movement.repository";
import { billingPolicyService } from "./billing-policy.service";
import { billingFinancialClientService } from "./billing-financial-client.service";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";

setupUnitTestEnv();

const COMPANY_ID = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const OBLIGATION_ID = "d1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("billingFinancialClientService", () => {
  beforeEach(() => {
    mock.reset();
    setupUnitTestEnv();
  });

  it("hides debt alert during trial", async () => {
    mock.method(billingPolicyService, "getCompanyBillingPolicy", async () => ({
      companyId: COMPANY_ID,
      isExempt: false,
      exemptionReason: null,
      requiresPayment: true,
      commercialModality: "TRIAL",
      operationalRestriction: "TRIAL_LIMITS",
    }));
    const alert = await billingFinancialClientService.resolveFinancialDebtAlert(COMPANY_ID);
    assert.equal(alert, null);
  });

  it("returns pending debt alert for billable company", async () => {
    mock.method(billingPolicyService, "getCompanyBillingPolicy", async () => ({
      companyId: COMPANY_ID,
      isExempt: false,
      exemptionReason: null,
      requiresPayment: true,
      commercialModality: "STANDARD",
    }));
    mock.method(billingFinancialObligationRepository, "listForAdminFiltersPaged", async () => ({
      rows: [
        {
          id: OBLIGATION_ID,
          companyId: COMPANY_ID,
          billingSubscriptionId: "sub",
          billingSubscriptionTermId: "term",
          contractPeriodStart: "2030-01-01T00:00:00.000Z",
          contractPeriodEnd: "2030-02-01T00:00:00.000Z",
          snapshotAgreedAmount: "50.000000",
          snapshotCurrency: "USD",
          settlementAgreedAmount: "50.000000",
          settlementCurrency: "USD",
          fxQuoteId: null,
          fxQuoteRate: null,
          fxQuoteSource: null,
          fxQuoteEffectiveAt: null,
          fxRoundingPolicy: null,
          dueAt: "2030-01-08T00:00:00.000Z",
          createdByUserId: null,
          createdAt: "2030-01-01T00:00:00.000Z",
          companyName: "Demo",
        },
      ],
      total: 1,
    }));
    mock.method(
      billingFinancialTransferMovementRepository,
      "listByCompanyAndObligationIds",
      async () => [],
    );
    const alert = await billingFinancialClientService.resolveFinancialDebtAlert(COMPANY_ID);
    assert.ok(alert);
    assert.equal(alert?.status, "PENDING");
    assert.equal(alert?.obligationId, OBLIGATION_ID);
  });

  it("hides bank instructions for trial and exempt companies without collectible debt", async () => {
    mock.method(billingPolicyService, "getCompanyBillingPolicy", async () => ({
      companyId: COMPANY_ID,
      isExempt: false,
      exemptionReason: null,
      requiresPayment: true,
      commercialModality: "TRIAL",
      operationalRestriction: "TRIAL_LIMITS",
    }));
    const trial = await billingFinancialClientService.getBankInstructionsForCompany(COMPANY_ID);
    assert.deepEqual(trial.accounts, []);

    mock.method(billingPolicyService, "getCompanyBillingPolicy", async () => ({
      companyId: COMPANY_ID,
      isExempt: true,
      exemptionReason: "PERMANENT",
      requiresPayment: false,
      commercialModality: "EXEMPT",
      operationalRestriction: "NONE",
    }));
    mock.method(billingFinancialObligationRepository, "listForAdminFiltersPaged", async () => ({
      rows: [],
      total: 0,
    }));
    const exempt = await billingFinancialClientService.getBankInstructionsForCompany(COMPANY_ID);
    assert.deepEqual(exempt.accounts, []);
  });

  it("keeps bank instructions for later exemptions when historical collectible debt remains", async () => {
    mock.method(billingPolicyService, "getCompanyBillingPolicy", async () => ({
      companyId: COMPANY_ID,
      isExempt: true,
      exemptionReason: "PERMANENT",
      requiresPayment: false,
      commercialModality: "EXEMPT",
      operationalRestriction: "NONE",
    }));
    mock.method(billingFinancialObligationRepository, "listForAdminFiltersPaged", async () => ({
      rows: [
        {
          id: OBLIGATION_ID,
          companyId: COMPANY_ID,
          billingSubscriptionId: "sub",
          billingSubscriptionTermId: "term",
          contractPeriodStart: "2030-01-01T00:00:00.000Z",
          contractPeriodEnd: "2030-02-01T00:00:00.000Z",
          snapshotAgreedAmount: "50.000000",
          snapshotCurrency: "USD",
          settlementAgreedAmount: "50.000000",
          settlementCurrency: "USD",
          fxQuoteId: null,
          fxQuoteRate: null,
          fxQuoteSource: null,
          fxQuoteEffectiveAt: null,
          fxRoundingPolicy: null,
          dueAt: "2030-01-08T00:00:00.000Z",
          createdByUserId: null,
          createdAt: "2030-01-01T00:00:00.000Z",
          companyName: "Demo",
        },
      ],
      total: 1,
    }));
    mock.method(
      billingFinancialTransferMovementRepository,
      "listByCompanyAndObligationIds",
      async () => [],
    );
    const result = await billingFinancialClientService.getBankInstructionsForCompany(COMPANY_ID);
    assert.ok(result.accounts.length > 0);
    assert.equal(result.accounts[0]?.currency, "USD");
  });
});