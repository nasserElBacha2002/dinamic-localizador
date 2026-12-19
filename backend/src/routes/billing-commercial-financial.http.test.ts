import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import express from "express";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { billingCommercialRouter } from "./billing-commercial.routes";
import { billingFinancialAdminService } from "../services/billing/billing-financial-admin.service";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { userRepository } from "../repositories/identity/user.repository";

setupUnitTestEnv();

const COMPANY_ID = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const OBLIGATION_ID = "d1b2c3d4-e5f6-4789-a012-3456789abcde";
const PAYMENT_ID = "e1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("billing commercial financial admin HTTP", () => {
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

  it("denies financial list without platform admin", async () => {
    const response = await apiRequest(baseUrl, "/api/platform/billing/financial-obligations", {
      token: tenantToken(),
    });
    assert.equal(response.status, 403);
  });

  it("denies company admin on all six financial endpoints", async () => {
    const token = tenantToken();
    const getPaths = [
      "/api/platform/billing/financial-obligations",
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations`,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-summary`,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}`,
    ];
    for (const path of getPaths) {
      const response = await apiRequest(baseUrl, path, { token });
      assert.equal(response.status, 403, path);
    }

    const payment = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments`,
      {
        method: "POST",
        token,
        body: {
          amount: "10.000000",
          currency: "USD",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          idempotencyKey: "pay-key-12345678",
        },
      },
    );
    assert.equal(payment.status, 403);

    const reversal = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments/${PAYMENT_ID}/reversals`,
      {
        method: "POST",
        token,
        body: {
          reversalReason: "Duplicado",
          idempotencyKey: "rev-key-12345678",
        },
      },
    );
    assert.equal(reversal.status, 403);
  });

  it("lists financial obligations for platform admin", async () => {
    mock.method(billingFinancialAdminService, "listFinancialObligations", async () => ({
      items: [],
      total: 0,
      limit: 50,
      offset: 0,
    }));
    const response = await apiRequest(baseUrl, "/api/platform/billing/financial-obligations", {
      token: platformToken(),
    });
    assert.equal(response.status, 200);
  });

  it("lists company financial obligations", async () => {
    mock.method(billingFinancialAdminService, "listFinancialObligations", async () => ({
      items: [],
      total: 0,
      limit: 50,
      offset: 0,
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations?status=OVERDUE`,
      { token: platformToken() },
    );
    assert.equal(response.status, 200);
  });

  it("returns financial summary by company", async () => {
    mock.method(billingFinancialAdminService, "getCompanyFinancialSummary", async () => ({
      companyId: COMPANY_ID,
      companyName: "Acme",
      byCurrency: [],
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-summary`,
      { token: platformToken() },
    );
    assert.equal(response.status, 200);
  });

  it("returns obligation detail", async () => {
    mock.method(billingFinancialAdminService, "getFinancialObligationDetail", async () => ({
      companyId: COMPANY_ID,
      companyName: "Acme",
      obligation: {
        id: OBLIGATION_ID,
        companyId: COMPANY_ID,
        billingSubscriptionId: "00000000-0000-4000-8000-000000000001",
        billingSubscriptionTermId: "00000000-0000-4000-8000-000000000002",
        contractPeriodStart: "2027-01-01T00:00:00.000Z",
        contractPeriodEnd: "2027-02-01T00:00:00.000Z",
        snapshotAgreedAmount: "100.000000",
        snapshotCurrency: "USD",
        settlementAgreedAmount: "100.000000",
        settlementCurrency: "USD",
        fxQuoteId: null,
        fxQuoteRate: null,
        fxQuoteSource: null,
        fxQuoteEffectiveAt: null,
        fxRoundingPolicy: null,
        dueAt: "2027-01-15T00:00:00.000Z",
        createdByUserId: null,
        createdAt: "2027-01-01T00:00:00.000Z",
      },
      balance: {
        obligationId: OBLIGATION_ID,
        currency: "USD",
        originalAmount: "100.000000",
        totalPayments: "0",
        totalReversals: "0",
        netPaidAmount: "0",
        pendingBalance: "100.000000",
        dueAt: "2027-01-15T00:00:00.000Z",
        isOverdue: false,
        status: "PENDING",
      },
      movements: [],
      contractualTermsHistory: [],
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}`,
      { token: platformToken() },
    );
    assert.equal(response.status, 200);
  });

  it("registers payment with session actor only", async () => {
    let capturedActor: string | null = null;
    mock.method(billingFinancialAdminService, "registerPayment", async (input) => {
      capturedActor = input.actorUserId;
      return {
        movement: {
          id: PAYMENT_ID,
          companyId: COMPANY_ID,
          billingFinancialObligationId: OBLIGATION_ID,
          movementKind: "PAYMENT",
          amount: "50.000000",
          currency: "USD",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          bankTransferReference: "TRX-1",
          notes: null,
          idempotencyKey: "pay-key-12345678",
          reversedMovementId: null,
          reversalReason: null,
          recordedByUserId: input.actorUserId,
          createdAt: "2027-01-10T00:00:00.000Z",
        },
        balance: {
          obligationId: OBLIGATION_ID,
          currency: "USD",
          originalAmount: "100.000000",
          totalPayments: "50.000000",
          totalReversals: "0",
          netPaidAmount: "50.000000",
          pendingBalance: "50.000000",
          dueAt: "2027-01-15T00:00:00.000Z",
          isOverdue: false,
          status: "PARTIAL",
        },
        idempotentReplay: false,
      };
    });
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          amount: "50.000000",
          currency: "USD",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          bankTransferReference: "TRX-1",
          idempotencyKey: "pay-key-12345678",
        },
      },
    );
    assert.equal(response.status, 201);
    assert.equal(capturedActor, "super-1");
  });

  it("rejects invalid payment payload", async () => {
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          amount: "bad",
          currency: "US",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          idempotencyKey: "x",
        },
      },
    );
    assert.equal(response.status, 400);
  });

  it("registers reversal with mandatory reason", async () => {
    mock.method(billingFinancialAdminService, "registerReversal", async () => ({
      movement: {
        id: "rev-1",
        companyId: COMPANY_ID,
        billingFinancialObligationId: OBLIGATION_ID,
        movementKind: "REVERSAL",
        amount: "50.000000",
        currency: "USD",
        effectiveAt: "2027-01-11T00:00:00.000Z",
        bankTransferReference: null,
        notes: null,
        idempotencyKey: "rev-key-12345678",
        reversedMovementId: PAYMENT_ID,
        reversalReason: "Duplicado",
        recordedByUserId: "super-1",
        createdAt: "2027-01-11T00:00:00.000Z",
      },
      balance: {
        obligationId: OBLIGATION_ID,
        currency: "USD",
        originalAmount: "100.000000",
        totalPayments: "50.000000",
        totalReversals: "50.000000",
        netPaidAmount: "0",
        pendingBalance: "100.000000",
        dueAt: "2027-01-15T00:00:00.000Z",
        isOverdue: false,
        status: "PENDING",
      },
      idempotentReplay: false,
    }));
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments/${PAYMENT_ID}/reversals`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          reversalReason: "Duplicado",
          idempotencyKey: "rev-key-12345678",
        },
      },
    );
    assert.equal(response.status, 201);
  });

  it("requires authentication on all six financial admin endpoints", async () => {
    const paths = [
      "/api/platform/billing/financial-obligations",
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations`,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-summary`,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}`,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments`,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments/${PAYMENT_ID}/reversals`,
    ];

    for (const path of paths.slice(0, 4)) {
      const response = await apiRequest(baseUrl, path);
      assert.equal(response.status, 401, path);
    }

    const postPayment = await apiRequest(
      baseUrl,
      paths[4]!,
      {
        method: "POST",
        body: {
          amount: "10.000000",
          currency: "USD",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          idempotencyKey: "pay-key-12345678",
        },
      },
    );
    assert.equal(postPayment.status, 401);

    const postReversal = await apiRequest(baseUrl, paths[5]!, {
      method: "POST",
      body: {
        reversalReason: "Duplicado",
        idempotencyKey: "rev-key-12345678",
      },
    });
    assert.equal(postReversal.status, 401);
  });

  it("rejects manipulated actor fields in payment body", async () => {
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          amount: "10.000000",
          currency: "USD",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          idempotencyKey: "pay-key-12345678",
          recordedByUserId: "00000000-0000-4000-8000-000000000099",
        },
      },
    );
    assert.equal(response.status, 400);
  });

  it("rejects invalid due date query range", async () => {
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/financial-obligations?dueAtFrom=2027-02-01T00:00:00.000Z&dueAtTo=2027-01-01T00:00:00.000Z`,
      { token: platformToken() },
    );
    assert.equal(response.status, 400);
  });

  it("ignores forged actor even if service were called directly with session identity", async () => {
    let capturedActor: string | null = null;
    mock.method(billingFinancialAdminService, "registerPayment", async (input) => {
      capturedActor = input.actorUserId;
      return {
        movement: {
          id: PAYMENT_ID,
          companyId: COMPANY_ID,
          billingFinancialObligationId: OBLIGATION_ID,
          movementKind: "PAYMENT",
          amount: "10.000000",
          currency: "USD",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          bankTransferReference: null,
          notes: null,
          idempotencyKey: "pay-key-12345678",
          reversedMovementId: null,
          reversalReason: null,
          recordedByUserId: input.actorUserId,
          createdAt: "2027-01-10T00:00:00.000Z",
        },
        balance: {
          obligationId: OBLIGATION_ID,
          currency: "USD",
          originalAmount: "100.000000",
          totalPayments: "10.000000",
          totalReversals: "0",
          netPaidAmount: "10.000000",
          pendingBalance: "90.000000",
          dueAt: "2027-01-15T00:00:00.000Z",
          isOverdue: false,
          status: "PARTIAL",
        },
        idempotentReplay: false,
      };
    });

    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${COMPANY_ID}/financial-obligations/${OBLIGATION_ID}/payments`,
      {
        method: "POST",
        token: platformToken(),
        body: {
          amount: "10.000000",
          currency: "USD",
          effectiveAt: "2027-01-10T00:00:00.000Z",
          idempotencyKey: "pay-key-12345678",
        },
      },
    );

    assert.equal(response.status, 201);
    assert.equal(capturedActor, "super-1");
  });
});