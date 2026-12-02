import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { platformCompanyRouter } from "./platform-company.routes";
import { platformCompanyService } from "../services/companies/platform-company.service";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";

setupUnitTestEnv();

describe("platform company lookups HTTP", () => {
  let baseUrl = "";
  let close: (() => Promise<void>) | null = null;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/platform", authenticate, platformCompanyRouter);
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

  it("returns 401 without token", async () => {
    const response = await apiRequest(baseUrl, "/api/platform/companies/lookups?search=acme");
    assert.equal(response.status, 401);
  });

  it("returns 403 for non-platform admin", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "u1",
      active: true,
      isPlatformAdmin: false,
    }));
    const token = signTestToken({ userId: "u1", email: "u1@test.local", role: "ADMIN" });
    const response = await apiRequest(baseUrl, "/api/platform/companies/lookups?search=acme", { token });
    assert.equal(response.status, 403);
  });

  it("allows platform admin lookup search", async () => {
    mock.method(userRepository, "findById", async () => ({
      id: "super-1",
      active: true,
      isPlatformAdmin: true,
    }));
    mock.method(platformCompanyService, "listCompanyLookups", async () => [
      { id: "c1", name: "Acme", status: "ACTIVE" },
    ]);
    const token = signTestToken({
      userId: "super-1",
      email: "super@test.local",
      role: "ADMIN",
    });
    const response = await apiRequest(baseUrl, "/api/platform/companies/lookups?search=Acme&limit=20", {
      token,
    });
    assert.equal(response.status, 200);
    assert.equal((response.body.data as unknown[]).length, 1);
  });
});