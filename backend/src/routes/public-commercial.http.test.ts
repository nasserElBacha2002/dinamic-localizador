import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { errorHandler } from "../middleware/error-handler";
import { publicCommercialRouter } from "./public-commercial.routes";
import { publicCommercialCatalogService } from "../services/billing/public-commercial-catalog.service";
import { publicCommercialPromotionService } from "../services/billing/public-commercial-promotion.service";
import { publicCompanyRegistrationCheckoutService } from "../services/companies/public-company-registration-checkout.service";
import { publicCommercialOfferValidator } from "../utils/billing/public-commercial-offer";
import { apiRequest, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { resetRateLimitBucketsForTests } from "../middleware/rate-limit";

setupUnitTestEnv();

const PLAN_ID = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const TIER_ID = "b1b2c3d4-e5f6-4789-a012-3456789abcde";
const PRICE_ID = "c1b2c3d4-e5f6-4789-a012-3456789abcde";
const VALIDATED_AT = "2026-06-01T00:00:00.000Z";

const confirmedReview = {
  billingPlanId: PLAN_ID,
  billingPlanTierId: TIER_ID,
  billingPlanPriceId: PRICE_ID,
  amount: "300.000000",
  currency: "USD",
  billingPeriod: "MONTHLY" as const,
  priceKind: "REGULAR" as const,
  seatMin: 1,
  seatMax: 100,
  validatedAt: VALIDATED_AT,
};

describe("public commercial HTTP", () => {
  let baseUrl = "";
  let close: (() => Promise<void>) | null = null;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/public/commercial", publicCommercialRouter);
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
    resetRateLimitBucketsForTests();
  });

  it("returns launch promotion payload without authentication", async () => {
    mock.method(publicCommercialPromotionService, "getLaunchPromotion", async () => ({
      available: false,
      promotion: null,
    }));
    const response = await apiRequest(baseUrl, "/api/public/commercial/launch-promotion");
    assert.equal(response.status, 200);
    assert.equal(response.body.data.available, false);
  });

  it("returns public catalog without authentication", async () => {
    mock.method(publicCommercialCatalogService, "getPublicCatalog", async () => ({
      asOf: "2026-06-01T00:00:00.000Z",
      plans: [],
    }));
    const response = await apiRequest(baseUrl, "/api/public/commercial/catalog");
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data.plans, []);
  });

  it("rejects historical catalog query override", async () => {
    const response = await apiRequest(baseUrl, "/api/public/commercial/catalog?at=2020-01-01T00:00:00.000Z");
    assert.equal(response.status, 400);
  });

  it("validates commercial offer without authentication", async () => {
    const mockFn = mock.method(publicCommercialOfferValidator, "validatePublicCommercialOfferSelection", async () => ({
      billingPlanId: PLAN_ID,
      planDisplayName: "Plan",
      billingPlanTierId: TIER_ID,
      tierDisplayName: "Tier",
      billingPlanPriceId: PRICE_ID,
      agreedAmount: "300.000000",
      currency: "USD",
      billingPeriod: "MONTHLY" as const,
      priceKind: "REGULAR" as const,
      seatMin: 1,
      seatMax: 100,
      validatedAt: new Date(VALIDATED_AT),
    }));
    const response = await apiRequest(baseUrl, "/api/public/commercial/registration/validate-offer", {
      method: "POST",
      body: {
        billingPlanId: PLAN_ID,
        billingPlanTierId: TIER_ID,
        billingPlanPriceId: PRICE_ID,
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.amount, "300.000000");
    assert.equal(mockFn.mock.callCount(), 1);
  });

  it("exposes checkout simulation capability", async () => {
    mock.method(publicCompanyRegistrationCheckoutService, "isSimulationEnabled", () => true);
    const response = await apiRequest(baseUrl, "/api/public/commercial/checkout-simulation");
    assert.equal(response.status, 200);
    assert.equal(response.body.data.enabled, true);
    assert.equal(response.body.data.paymentModality, "SIMULATION");
    assert.equal(response.body.data.initialObligationDueCalendarDays, 7);
  });

  it("submits checkout without authentication", async () => {
    mock.method(publicCompanyRegistrationCheckoutService, "checkout", async () => ({
      message: "ok",
      requestId: "req-1",
      status: "REJECTED" as const,
    }));
    const response = await apiRequest(baseUrl, "/api/public/commercial/registration-requests", {
      method: "POST",
      body: {
        registrationRequestKey: "client-key-12345678",
        company: { name: "Acme", defaultTimezone: "America/Argentina/Buenos_Aires" },
        owner: {
          name: "Admin",
          email: "admin@acme.test",
          password: "secure-password",
          passwordConfirmation: "secure-password",
        },
        commercialSelection: {
          billingPlanId: PLAN_ID,
          billingPlanTierId: TIER_ID,
          billingPlanPriceId: PRICE_ID,
        },
        confirmedCommercialReview: confirmedReview,
        simulationOutcome: "REJECTED",
        companyWebsite: "",
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.status, "REJECTED");
  });

  it("rejects registration with tampered UUIDs in body", async () => {
    const response = await apiRequest(baseUrl, "/api/public/commercial/registration-requests", {
      method: "POST",
      body: {
        registrationRequestKey: "client-key-12345678",
        company: { name: "Acme" },
        owner: {
          name: "Admin",
          email: "admin@acme.test",
          password: "secure-password",
          passwordConfirmation: "secure-password",
        },
        commercialSelection: {
          billingPlanId: "not-uuid",
          billingPlanTierId: TIER_ID,
          billingPlanPriceId: PRICE_ID,
        },
        confirmedCommercialReview: confirmedReview,
        simulationOutcome: "REJECTED",
      },
    });
    assert.equal(response.status, 400);
  });
});