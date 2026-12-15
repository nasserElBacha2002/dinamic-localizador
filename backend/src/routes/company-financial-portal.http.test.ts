import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { companyRouter } from "./company.routes";
import { billingFinancialClientService } from "../services/billing/billing-financial-client.service";
import { companyContextService } from "../services/companies/company-context.service";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";

setupUnitTestEnv();

const COMPANY_A = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const COMPANY_B = "b1b2c3d4-e5f6-4789-a012-3456789abcde";
const OBLIGATION_ID = "d1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("company financial portal HTTP", () => {
  let baseUrl = "";
  let close: (() => Promise<void>) | null = null;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/companies", authenticate, companyRouter);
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
    setupUnitTestEnv();
  });

  const ownerToken = () => {
    mock.method(userRepository, "findById", async () => ({
      id: "owner-1",
      active: true,
      isPlatformAdmin: false,
    }));
    mock.method(companyContextService, "resolveCompanyContext", async (_userId, companyId) => ({
      company: { id: companyId, name: "Demo", status: "ACTIVE", defaultTimezone: "UTC" },
      membership: { companyId, userId: "owner-1", role: "OWNER", active: true },
    }));
    return signTestToken({ userId: "owner-1", email: "owner@test.local", role: "ADMIN", companyId: COMPANY_A });
  };

  const readOnlyToken = () => {
    mock.method(userRepository, "findById", async () => ({
      id: "read-1",
      active: true,
      isPlatformAdmin: false,
    }));
    mock.method(companyContextService, "resolveCompanyContext", async (_userId, companyId) => ({
      company: { id: companyId, name: "Demo", status: "ACTIVE", defaultTimezone: "UTC" },
      membership: { companyId, userId: "read-1", role: "READ_ONLY", active: true },
    }));
    return signTestToken({ userId: "read-1", email: "read@test.local", role: "ADMIN", companyId: COMPANY_A });
  };

  it("denies read-only users on summary", async () => {
    const response = await apiRequest(baseUrl, `/api/companies/${COMPANY_A}/financial-portal/summary`, {
      token: readOnlyToken(),
    });
    assert.equal(response.status, 403);
  });

  it("allows OWNER on summary", async () => {
    mock.method(billingFinancialClientService, "getCompanySummary", async () => ({
      companyId: COMPANY_A,
      byCurrency: [],
      contractSummary: null,
    }));
    const response = await apiRequest(baseUrl, `/api/companies/${COMPANY_A}/financial-portal/summary`, {
      token: ownerToken(),
    });
    assert.equal(response.status, 200);
  });

  it("does not use companyId from body for obligations list", async () => {
    mock.method(billingFinancialClientService, "listObligations", async (input) => {
      assert.equal(input.companyId, COMPANY_A);
      return { items: [], total: 0, limit: 50, offset: 0 };
    });
    const response = await apiRequest(
      baseUrl,
      `/api/companies/${COMPANY_A}/financial-portal/obligations?companyId=${COMPANY_B}`,
      { token: ownerToken() },
    );
    assert.equal(response.status, 200);
  });

  it("allows obligation detail for owner", async () => {
    mock.method(billingFinancialClientService, "getObligationDetail", async () => ({
      obligation: {
        id: OBLIGATION_ID,
        contractPeriodStart: "2030-01-01T00:00:00.000Z",
        contractPeriodEnd: "2030-02-01T00:00:00.000Z",
        snapshotAgreedAmount: "10.000000",
        snapshotCurrency: "USD",
        dueAt: "2030-01-08T00:00:00.000Z",
      },
      balance: {
        originalAmount: "10.000000",
        netPaidAmount: "0",
        pendingBalance: "10.000000",
        currency: "USD",
        dueAt: "2030-01-08T00:00:00.000Z",
        status: "PENDING",
        isOverdue: false,
      },
      movements: [],
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/companies/${COMPANY_A}/financial-portal/obligations/${OBLIGATION_ID}`,
      { token: ownerToken() },
    );
    assert.equal(response.status, 200);
    const payload = JSON.stringify(response.body.data ?? response.body);
    assert.doesNotMatch(payload, /createdByUserId|idempotencyKey|recordedByUserId|reversalReason/i);
  });

  it("scopes obligation detail to route companyId", async () => {
    mock.method(billingFinancialClientService, "getObligationDetail", async (input) => {
      assert.equal(input.companyId, COMPANY_A);
      return {
        obligation: {
          id: OBLIGATION_ID,
          contractPeriodStart: "2030-01-01T00:00:00.000Z",
          contractPeriodEnd: "2030-02-01T00:00:00.000Z",
          snapshotAgreedAmount: "10.000000",
          snapshotCurrency: "USD",
          dueAt: "2030-01-08T00:00:00.000Z",
        },
        balance: {
          originalAmount: "10.000000",
          netPaidAmount: "0",
          pendingBalance: "10.000000",
          currency: "USD",
          dueAt: "2030-01-08T00:00:00.000Z",
          status: "PENDING" as const,
          isOverdue: false,
        },
        movements: [],
      };
    });
    const response = await apiRequest(
      baseUrl,
      `/api/companies/${COMPANY_A}/financial-portal/obligations/${OBLIGATION_ID}?companyId=${COMPANY_B}`,
      { token: ownerToken() },
    );
    assert.equal(response.status, 200);
  });
});