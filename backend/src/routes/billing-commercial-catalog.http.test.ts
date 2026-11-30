import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { billingCommercialRouter } from "./billing-commercial.routes";
import { billingCommercialAdminService } from "../services/billing/billing-commercial-admin.service";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";

setupUnitTestEnv();

const PLAN_ID = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const TIER_ID = "b1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("billing commercial catalog HTTP", () => {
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
      await close;
    }
  });

  beforeEach(() => {
    mock.reset();
  });

  it("returns 401 without token on catalog list", async () => {
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog");
    assert.equal(response.status, 401);
  });

  it("returns 403 for non-platform admin on catalog list", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "u1",
      active: true,
      isPlatformAdmin: false,
    }));
    const token = signTestToken({ userId: "u1", email: "u1@test.local", role: "ADMIN" });
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog", { token });
    assert.equal(response.status, 403);
    assert.equal((response.body.error as { code?: string })?.code, "PLATFORM_ADMIN_REQUIRED");
  });

  it("allows platform admin to list catalog", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(billingCommercialAdminService, "listCommercialCatalog", async () => []);
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog", { token });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, []);
  });

  it("rejects create plan with invalid body", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/plans", {
      method: "POST",
      token,
      body: { planCode: "", displayName: "" },
    });
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("creates plan through admin service", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(billingCommercialAdminService, "createPlan", async () => ({
      id: PLAN_ID,
      planCode: "TEST_PLAN",
      displayName: "Test",
      description: null,
      planKind: "STANDARD",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/plans", {
      method: "POST",
      token,
      body: {
        planCode: "TEST_PLAN",
        displayName: "Test",
        adminRequestKey: "req-create-plan",
      },
    });
    assert.equal(response.status, 201);
    assert.equal((response.body.data as { planCode?: string })?.planCode, "TEST_PLAN");
  });

  it("rejects publish price with more than six decimal places", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/tiers/${TIER_ID}/prices`,
      {
        method: "POST",
        token,
        body: {
          amount: "350.1234567",
          currency: "USD",
          billingPeriod: "MONTHLY",
          effectiveFrom: "2027-01-01T00:00:00.000Z",
          adminRequestKey: "req-amount-scale",
        },
      },
    );
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("rejects publish price with invalid amount", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/tiers/${TIER_ID}/prices`,
      {
        method: "POST",
        token,
        body: {
          amount: "not-a-number",
          currency: "USD",
          billingPeriod: "MONTHLY",
          effectiveFrom: "2027-01-01T00:00:00.000Z",
          adminRequestKey: "req-invalid-amount",
        },
      },
    );
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("rejects publish price amount outside DECIMAL(18,6) integer width", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/tiers/${TIER_ID}/prices`,
      {
        method: "POST",
        token,
        body: {
          amount: "1234567890123.00",
          currency: "USD",
          billingPeriod: "MONTHLY",
          effectiveFrom: "2027-01-01T00:00:00.000Z",
          adminRequestKey: "req-decimal-width",
        },
      },
    );
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("publishes catalog price through admin service", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(billingCommercialAdminService, "publishCatalogPriceVersion", async () => ({
      id: "p1",
      billingPlanTierId: TIER_ID,
      amount: "350.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      effectiveFrom: "2027-02-01T00:00:00.000Z",
      effectiveTo: null,
      createdAt: "2027-01-01T00:00:00.000Z",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/tiers/${TIER_ID}/prices`,
      {
        method: "POST",
        token,
        body: {
          amount: "350.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          effectiveFrom: "2027-02-01T00:00:00.000Z",
          adminRequestKey: "req-publish-price",
        },
      },
    );
    assert.equal(response.status, 201);
    assert.equal((response.body.data as { amount?: string })?.amount, "350.000000");
  });

  it("returns tier price history", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(billingCommercialAdminService, "listTierPriceHistory", async () => [
      {
        id: "p-old",
        billingPlanTierId: TIER_ID,
        amount: "300.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        effectiveFrom: "2026-01-01T00:00:00.000Z",
        effectiveTo: "2027-02-01T00:00:00.000Z",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "p-new",
        billingPlanTierId: TIER_ID,
        amount: "350.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        effectiveFrom: "2027-02-01T00:00:00.000Z",
        effectiveTo: null,
        createdAt: "2027-01-01T00:00:00.000Z",
      },
    ]);
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/tiers/${TIER_ID}/prices`,
      { token },
    );
    assert.equal(response.status, 200);
    const rows = response.body.data as unknown[];
    assert.equal(rows.length, 2);
  });

  it("rejects publish price without timezone", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/tiers/${TIER_ID}/prices`,
      {
        method: "POST",
        token,
        body: {
          amount: "350.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          effectiveFrom: "2027-01-01T00:00:00",
          adminRequestKey: "req-no-tz",
        },
      },
    );
    assert.equal(response.status, 400);
  });

  it("updates plan metadata through admin service", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(billingCommercialAdminService, "updatePlanMetadata", async () => ({
      id: PLAN_ID,
      planCode: "TEST_PLAN",
      displayName: "Updated",
      description: null,
      planKind: "STANDARD",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/plans/${PLAN_ID}`,
      {
        method: "PATCH",
        token,
        body: {
          displayName: "Updated",
          isPublicForNewSubscription: true,
          adminRequestKey: "req-patch-plan",
        },
      },
    );
    assert.equal(response.status, 200);
    assert.equal((response.body.data as { displayName?: string })?.displayName, "Updated");
  });

  it("creates tier through admin service", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(billingCommercialAdminService, "createTier", async () => ({
      id: TIER_ID,
      billingPlanId: PLAN_ID,
      tierCode: "A",
      displayName: "Tier A",
      seatMin: 1,
      seatMax: 10,
      sortOrder: 0,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/plans/${PLAN_ID}/tiers`,
      {
        method: "POST",
        token,
        body: {
          tierCode: "A",
          displayName: "Tier A",
          seatMin: 1,
          seatMax: 10,
          adminRequestKey: "req-create-tier",
        },
      },
    );
    assert.equal(response.status, 201);
  });

  it("updates tier metadata through admin service", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(billingCommercialAdminService, "updateTierMetadata", async () => ({
      id: TIER_ID,
      billingPlanId: PLAN_ID,
      tierCode: "A",
      displayName: "Tier B",
      seatMin: 1,
      seatMax: 20,
      sortOrder: 1,
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/tiers/${TIER_ID}`,
      {
        method: "PATCH",
        token,
        body: {
          displayName: "Tier B",
          seatMax: 20,
          sortOrder: 1,
          adminRequestKey: "req-patch-tier",
        },
      },
    );
    assert.equal(response.status, 200);
    assert.equal((response.body.data as { seatMax?: number })?.seatMax, 20);
  });

  it("rejects mutation bodies without adminRequestKey", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/plans", {
      method: "POST",
      token,
      body: {
        planCode: "TEST_PLAN",
        displayName: "Test",
      },
    });
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("rejects plan patch with only adminRequestKey", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/catalog/plans/${PLAN_ID}`,
      {
        method: "PATCH",
        token,
        body: { adminRequestKey: "only-key" },
      },
    );
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("propagates actor and adminRequestKey to createPlan", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    const createPlanMock = mock.method(billingCommercialAdminService, "createPlan", async () => ({
      id: PLAN_ID,
      planCode: "TEST_PLAN",
      displayName: "Test",
      description: null,
      planKind: "STANDARD",
      sortOrder: 0,
      isActive: true,
      isPublicForNewSubscription: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/plans", {
      method: "POST",
      token,
      body: {
        planCode: "TEST_PLAN",
        displayName: "Test",
        adminRequestKey: "prop-key",
      },
    });
    assert.equal(response.status, 201);
    const callInput = createPlanMock.mock.calls[0]?.arguments[0] as {
      actorUserId?: string;
      adminRequestKey?: string;
    };
    assert.equal(callInput?.actorUserId, "super-1");
    assert.equal(callInput?.adminRequestKey, "prop-key");
  });
});