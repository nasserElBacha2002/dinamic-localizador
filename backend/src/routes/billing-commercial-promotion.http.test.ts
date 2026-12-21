import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { billingCommercialRouter } from "./billing-commercial.routes";
import { billingCommercialPromotionHttpService } from "../services/billing/billing-commercial-promotion-http.service";
import { billingCommercialPromotionService } from "../services/billing/billing-commercial-promotion.service";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";

setupUnitTestEnv();

const PROMOTION_ID = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const COMPANY_ID = "b1b2c3d4-e5f6-4789-a012-3456789abcde";
const ADHESION_ID = "c1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("billing commercial promotion HTTP", () => {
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

  const tenantToken = () => {
    mock.method(userRepository, "findById", async () => ({
      id: "u-tenant",
      active: true,
      isPlatformAdmin: false,
      companyId: COMPANY_ID,
    }));
    return signTestToken({
      userId: "u-tenant",
      email: "tenant@test.local",
      role: "ADMIN",
      companyId: COMPANY_ID,
    });
  };

  it("denies promotion list for non-platform admin", async () => {
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/promotions", {
      token: tenantToken(),
    });
    assert.equal(response.status, 403);
  });

  it("lists promotions for platform admin", async () => {
    mock.method(billingCommercialPromotionHttpService, "listAdminPromotions", async () => ({
      items: [],
      total: 0,
      limit: 25,
      offset: 0,
    }));
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/promotions", {
      token: platformToken(),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.total, 0);
  });

  it("rejects create promotion with invalid body", async () => {
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/promotions", {
      method: "POST",
      token: platformToken(),
      body: { displayName: "" },
    });
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("creates promotion through service", async () => {
    mock.method(billingCommercialPromotionService, "createPromotion", async () => ({
      id: PROMOTION_ID,
      promotionCode: "TEST_PROMO",
      displayName: "Test",
      description: null,
      status: "DRAFT",
      adhesionOpensAt: null,
      adhesionClosesAt: null,
      billingPlanId: COMPANY_ID,
      referenceCurrency: "USD",
      referenceMonthlyAmount: "10.000000",
      termsVersion: "v1",
      cancellationPolicyJson: null,
      publicWebsiteEnabled: false,
      createdByUserId: "super-1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stages: [],
    }));
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/promotions", {
      method: "POST",
      token: platformToken(),
      body: {
        promotionCode: "TEST_PROMO",
        displayName: "Test",
        billingPlanId: COMPANY_ID,
        referenceCurrency: "USD",
        referenceMonthlyAmount: "10",
        termsVersion: "v1",
        stages: [
          {
            stageOrder: 1,
            stageKind: "TRIAL_NO_COMMITMENT",
            periodCount: 1,
            contractualCommitment: false,
          },
        ],
      },
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.data.promotionCode, "TEST_PROMO");
  });

  it("lists company promotion adhesions", async () => {
    mock.method(billingCommercialPromotionHttpService, "listCompanyAdhesions", async () => ({
      items: [],
      total: 0,
      limit: 25,
      offset: 0,
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/promotion-adhesions`,
      { token: platformToken() },
    );
    assert.equal(response.status, 200);
  });

  it("previews cancellation penalty as platform admin", async () => {
    mock.method(billingCommercialPromotionService, "previewCancellationPenalty", async () => ({
      phase: "TRIAL_NO_COMMITMENT",
      penaltyApplies: false,
      financialIssuanceAllowed: false,
      label: "Sin penalidad",
      detail: null,
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/promotion-adhesions/${ADHESION_ID}/cancellation-penalty-preview`,
      { token: platformToken() },
    );
    assert.equal(response.status, 200);
  });
});