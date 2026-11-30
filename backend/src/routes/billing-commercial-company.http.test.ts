import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { billingCommercialRouter } from "./billing-commercial.routes";
import { billingNegotiatedContractService } from "../services/billing/billing-negotiated-contract.service";
import { billingCommercialBenefitService } from "../services/billing/billing-commercial-benefit.service";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";

setupUnitTestEnv();

const COMPANY_ID = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const SUBSCRIPTION_ID = "b1b2c3d4-e5f6-4789-a012-3456789abcde";
const PLAN_ID = "c1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("billing commercial company admin HTTP", () => {
  let baseUrl = "";
  let close: (() => Promise<void>) | null = null;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/platform/billing", authenticate, billingCommercialRouter);
    app.use(errorHandler);
    const started = await startTestServer(app);
    baseUrl = started.baseUrl;
    close = started.close;
  });

  after(async () => {
    if (close) {
      await close();
    }
  });

  beforeEach(() => {
    mock.reset();
  });

  const platformToken = () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    return signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
  };

  it("lists company commercial contracts for platform admin", async () => {
    mock.method(
      billingNegotiatedContractService,
      "getCompanyCommercialContracts",
      async () => ({
        companyId: COMPANY_ID,
        billingPolicy: { companyId: COMPANY_ID, isExempt: false, requiresPayment: true },
        subscriptions: [],
        currentSubscription: null,
        currentTerms: null,
        termsHistory: [],
        catalogComparison: null,
        isCustomPlan: false,
      }),
    );
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/contracts`,
      { token: platformToken() },
    );
    assert.equal(response.status, 200);
  });

  it("creates negotiated agreement", async () => {
    mock.method(billingNegotiatedContractService, "createNegotiatedAgreement", async () => ({
      id: SUBSCRIPTION_ID,
      companyId: COMPANY_ID,
      billingPlanId: PLAN_ID,
      billingPlanTierId: null,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: "2027-01-01T00:00:00.000Z",
      effectiveTo: null,
      endedAt: null,
      adminRequestKey: null,
      adminRequestIdempotencyDigest: null,
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
      terms: [],
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/negotiated-agreements`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          billingPlanId: PLAN_ID,
          effectiveFrom: "2027-01-01T00:00:00.000Z",
          agreedAmount: "500.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          seatMin: 1,
          seatMax: 50,
        },
      },
    );
    assert.equal(response.status, 201);
  });

  it("lists commercial benefits", async () => {
    mock.method(billingCommercialBenefitService, "listCompanyCommercialBenefits", async () => ({
      active: [],
      future: [],
      ended: [],
      withoutAgreedSuccessor: [],
      history: [],
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/commercial-benefits`,
      { token: platformToken() },
    );
    assert.equal(response.status, 200);
  });

  it("registers commercial benefit on subscription", async () => {
    mock.method(billingCommercialBenefitService, "registerCommercialBenefit", async () => ({
      id: "term-1",
      billingSubscriptionId: SUBSCRIPTION_ID,
      agreedAmount: "400.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "PROMOTIONAL",
      seatMin: 1,
      seatMax: 50,
      billingPlanId: null,
      billingPlanTierId: null,
      billingPlanPriceId: null,
      effectiveFrom: "2027-02-01T00:00:00.000Z",
      effectiveTo: null,
      cancelledAt: null,
      commercialReference: "DIN406_BENEFIT",
      commercialBenefitKind: "FIXED_FINAL_AMOUNT",
      commercialBenefitBaseAmount: "500.000000",
      commercialBenefitDiscountPercent: null,
      commercialBenefitDiscountAmount: null,
      commercialBenefitReason: "Descuento lanzamiento",
      createdByUserId: "super-1",
      adminRequestKey: null,
      adminRequestIdempotencyDigest: null,
      createdAt: "2027-02-01T00:00:00.000Z",
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/subscriptions/${SUBSCRIPTION_ID}/commercial-benefits`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          benefitKind: "FIXED_FINAL_AMOUNT",
          finalAgreedAmount: "400.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          seatMin: 1,
          seatMax: 50,
          effectiveFrom: "2027-02-01T00:00:00.000Z",
          reason: "Descuento lanzamiento",
        },
      },
    );
    assert.equal(response.status, 201);
  });

  it("returns 403 when subscription company mismatch on term revision", async () => {
    mock.method(billingNegotiatedContractService, "modifyContractualTerms", async () => {
      const { AppError } = await import("../errors/app-error");
      throw new AppError(403, "BILLING_SUBSCRIPTION_COMPANY_MISMATCH", "Mismatch");
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/subscriptions/${SUBSCRIPTION_ID}/contractual-terms`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          agreedAmount: "300.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          seatMin: 1,
          seatMax: 100,
          effectiveFrom: "2027-03-01T00:00:00.000Z",
        },
      },
    );
    assert.equal(response.status, 403);
    assert.equal(
      (response.body.error as { code?: string })?.code,
      "BILLING_SUBSCRIPTION_COMPANY_MISMATCH",
    );
  });
});