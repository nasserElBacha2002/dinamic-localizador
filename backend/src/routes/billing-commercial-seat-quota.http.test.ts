import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { billingCommercialRouter } from "./billing-commercial.routes";
import { commercialSeatQuotaSettingsService } from "../services/billing/commercial-seat-quota-settings.service";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";

setupUnitTestEnv();

const COMPANY_ID = "c1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("billing commercial seat quota settings HTTP", () => {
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

  it("returns 401 without token", async () => {
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/commercial-seat-quota-settings`,
    );
    assert.equal(response.status, 401);
  });

  it("returns 403 for non-platform admin", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "u1",
      active: true,
      isPlatformAdmin: false,
    }));
    const token = signTestToken({ userId: "u1", email: "u1@test.local", role: "ADMIN" });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/commercial-seat-quota-settings`,
      { token },
    );
    assert.equal(response.status, 403);
    assert.equal((response.body.error as { code?: string })?.code, "PLATFORM_ADMIN_REQUIRED");
  });

  it("rejects invalid company id", async () => {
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
      "/api/platform/billing/companies/not-a-uuid/commercial-seat-quota-settings",
      { token },
    );
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("allows platform admin to read settings", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(commercialSeatQuotaSettingsService, "getSettings", async () => ({
      companyId: COMPANY_ID,
      globalMode: "DISABLED",
      companyMode: null,
      effectiveMode: "DISABLED",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/commercial-seat-quota-settings`,
      { token },
    );
    assert.equal(response.status, 200);
    assert.equal((response.body.data as { effectiveMode?: string })?.effectiveMode, "DISABLED");
  });

  it("rejects invalid patch body", async () => {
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
      `/api/platform/billing/companies/${COMPANY_ID}/commercial-seat-quota-settings`,
      {
        method: "PATCH",
        token,
        body: { companyMode: "INVALID" },
      },
    );
    assert.equal(response.status, 400);
    assert.equal((response.body.error as { code?: string })?.code, "VALIDATION_ERROR");
  });

  it("allows platform admin to patch settings", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(commercialSeatQuotaSettingsService, "updateSettings", async () => ({
      companyId: COMPANY_ID,
      globalMode: "DISABLED",
      companyMode: "OBSERVE",
      effectiveMode: "OBSERVE",
    }));
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/commercial-seat-quota-settings`,
      {
        method: "PATCH",
        token,
        body: { companyMode: "OBSERVE" },
      },
    );
    assert.equal(response.status, 200);
    assert.equal((response.body.data as { companyMode?: string })?.companyMode, "OBSERVE");
  });
});