/**
 * DIN-634 Fase 1.3 / 1.4 — payments, reversals, balances (ephemeral SQL only).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { isDatabaseIntegrationEnabled } from "../../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../../test-helpers/ephemeral-billing-exemption-database";
import { seedBillingLaunchPlan } from "./billing-launch-plan.seed";
import { billingCatalogService } from "./billing-catalog.service";
import { billingFinancialObligationService } from "./billing-financial-obligation.service";
import { billingFinancialTransferService } from "./billing-financial-transfer.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { isSqlDeadlockError } from "../../utils/sql-server-errors";
import { decimal18_6Equal } from "../../utils/billing/commercial-benefit-decimal";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const ACTOR_USER_ID = "00000000-0000-4000-8000-000000000099";
describeEphemeral("billing financial transfer service ephemeral", () => {
  let ephemeral: EphemeralBillingExemptionHandle;

  const seedDisposableCompany = async (name: string): Promise<string> => {
    const companyId = randomUUID();
    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("name", sql.NVarChar(200), name)
      .query(`
        INSERT INTO dbo.companies (id, name, default_timezone, status)
        VALUES (@companyId, @name, N'America/Argentina/Buenos_Aires', N'ACTIVE');
      `);
    return companyId;
  };

  const seedObligation = async (input: {
    companyId: string;
    amount: string;
    dueAt?: Date;
    referenceNow?: Date;
  }) => {
    const plan = await billingCatalogService.createPlan({
      planCode: `PAY_${Date.now().toString(36)}_${randomUUID().slice(0, 4)}`,
      displayName: "Payment test plan",
      planKind: "CUSTOM",
    });
    const effectiveFrom = new Date("2040-01-01T00:00:00.000Z");
    const sub = await billingSubscriptionService.createAdminSubscription({
      companyId: input.companyId,
      billingPlanId: plan.id,
      effectiveFrom,
      initialTerms: {
        agreedAmount: input.amount,
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 50,
        effectiveFrom,
        contractKind: "STANDARD_PAID",
        createdByUserId: ACTOR_USER_ID,
      },
    });
    const term = sub.terms[0];
    assert.ok(term);
    const referenceNow = input.referenceNow ?? new Date("2040-02-01T12:00:00.000Z");
    const created = await billingFinancialObligationService.generateFinancialObligation({
      companyId: input.companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2040-02-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2040-03-01T00:00:00.000Z"),
      dueAt: input.dueAt ?? new Date("2040-02-20T00:00:00.000Z"),
      referenceNow,
    });
    return { obligation: created.obligation, term, subscriptionId: sub.id };
  };

  before(async () => {
    ephemeral = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(ephemeral);
    await seedBillingLaunchPlan({ strictInitialPrice: true });
    await getPool()
      .request()
      .input("userId", sql.UniqueIdentifier, ACTOR_USER_ID)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE id = @userId)
        BEGIN
          INSERT INTO dbo.users (id, name, email, password_hash, role, active)
          VALUES (@userId, N'Transfer Actor', N'transfer-actor@test.local', N'x', N'ADMIN', 1);
        END
      `);
  });

  after(async () => {
    await destroyEphemeralBillingExemptionDatabase(ephemeral);
    assert.equal(ephemeral.evidence.destroyed, true);
  });

  it("records full and partial payments and reaches PAID", async () => {
    const companyId = await seedDisposableCompany(`Pay full ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "100.000000" });

    const partial = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "40.000000",
      currency: "USD",
      effectiveAt: new Date("2040-02-05T00:00:00.000Z"),
      idempotencyKey: `pay-partial-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
      referenceNow: new Date("2040-02-10T00:00:00.000Z"),
    });
    assert.equal(partial.idempotentReplay, false);

    const balancePartial = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
      referenceNow: new Date("2040-02-10T00:00:00.000Z"),
    });
    assert.equal(balancePartial.status, "PARTIAL");
    assert.equal(decimal18_6Equal(balancePartial.pendingBalance, "60.000000"), true);

    await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "60.000000",
      currency: "USD",
      effectiveAt: new Date("2040-02-08T00:00:00.000Z"),
      idempotencyKey: `pay-rest-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });

    const paid = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
    });
    assert.equal(paid.status, "PAID");
    assert.equal(decimal18_6Equal(paid.pendingBalance, "0"), true);
  });

  it("rejects excess payments and invalid amounts", async () => {
    const companyId = await seedDisposableCompany(`Pay excess ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "50.000000" });

    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: obligation.id,
          amount: "50.000001",
          currency: "USD",
          effectiveAt: new Date("2040-02-06T00:00:00.000Z"),
          idempotencyKey: `pay-excess-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_PAYMENT_EXCEEDS_BALANCE",
    );

    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: obligation.id,
          amount: "0",
          currency: "USD",
          effectiveAt: new Date("2040-02-06T00:00:00.000Z"),
          idempotencyKey: `pay-zero-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_INVALID_AMOUNT",
    );

    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: obligation.id,
          amount: "10.000000",
          currency: "ARS",
          effectiveAt: new Date("2040-02-06T00:00:00.000Z"),
          idempotencyKey: `pay-ccy-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_CURRENCY_MISMATCH",
    );
  });

  it("replays equivalent idempotent payments and rejects incompatible keys", async () => {
    const companyId = await seedDisposableCompany(`Pay idem ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "75.000000" });
    const key = `idem-${randomUUID()}`;
    const payload = {
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "25.000000",
      currency: "USD",
      effectiveAt: new Date("2040-02-07T00:00:00.000Z"),
      idempotencyKey: key,
      recordedByUserId: ACTOR_USER_ID,
    };
    const first = await billingFinancialTransferService.registerPayment(payload);
    const second = await billingFinancialTransferService.registerPayment(payload);
    assert.equal(second.movement.id, first.movement.id);
    assert.equal(second.idempotentReplay, true);

    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          ...payload,
          amount: "30.000000",
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY",
    );
  });

  it("serializes concurrent payments so combined net does not exceed the obligation", async () => {
    const companyId = await seedDisposableCompany(`Pay race ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "100.000000" });
    const base = {
      companyId,
      billingFinancialObligationId: obligation.id,
      currency: "USD" as const,
      effectiveAt: new Date("2040-02-09T00:00:00.000Z"),
      recordedByUserId: ACTOR_USER_ID,
    };
    const results = await Promise.allSettled([
      billingFinancialTransferService.registerPayment({
        ...base,
        amount: "60.000000",
        idempotencyKey: `race-a-${randomUUID()}`,
      }),
      billingFinancialTransferService.registerPayment({
        ...base,
        amount: "60.000000",
        idempotencyKey: `race-b-${randomUUID()}`,
      }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const failure = rejected[0]?.status === "rejected" ? rejected[0].reason : null;
    assert.ok(
      failure instanceof AppError &&
        (failure.code === "BILLING_FINANCIAL_PAYMENT_EXCEEDS_BALANCE" ||
          failure.code === "BILLING_FINANCIAL_MOVEMENT_LOCK_TIMEOUT" ||
          isSqlDeadlockError(failure)),
    );

    const balance = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
    });
    assert.equal(decimal18_6Equal(balance.netPaidAmount, "60.000000"), true);
  });

  it("registers reversals and reopens balance; blocks duplicate reversals", async () => {
    const companyId = await seedDisposableCompany(`Rev ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "80.000000" });
    const payment = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "80.000000",
      currency: "USD",
      effectiveAt: new Date("2040-02-11T00:00:00.000Z"),
      idempotencyKey: `pay-rev-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });

    const reversal = await billingFinancialTransferService.registerReversal({
      companyId,
      billingFinancialObligationId: obligation.id,
      paymentMovementId: payment.movement.id,
      reversalReason: "Bank reject",
      idempotencyKey: `rev-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
      referenceNow: new Date("2040-02-12T00:00:00.000Z"),
    });
    assert.equal(reversal.idempotentReplay, false);
    assert.equal(decimal18_6Equal(reversal.movement.amount, "80.000000"), true);

    const balance = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
      referenceNow: new Date("2040-02-12T00:00:00.000Z"),
    });
    assert.equal(balance.status, "PENDING");

    await assert.rejects(
      () =>
        billingFinancialTransferService.registerReversal({
          companyId,
          billingFinancialObligationId: obligation.id,
          paymentMovementId: payment.movement.id,
          reversalReason: "Duplicate",
          idempotencyKey: `rev-dup-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_PAYMENT_ALREADY_REVERSED",
    );
  });

  it("marks obligations OVERDUE after due date while preserving partial paid amount", async () => {
    const companyId = await seedDisposableCompany(`Overdue ${Date.now()}`);
    const { obligation } = await seedObligation({
      companyId,
      amount: "200.000000",
      dueAt: new Date("2040-02-15T00:00:00.000Z"),
    });
    await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "50.000000",
      currency: "USD",
      effectiveAt: new Date("2040-02-10T00:00:00.000Z"),
      idempotencyKey: `overdue-p-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const balance = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
      referenceNow: new Date("2040-02-16T00:00:00.000Z"),
    });
    assert.equal(balance.status, "OVERDUE");
    assert.equal(decimal18_6Equal(balance.netPaidAmount, "50.000000"), true);
    assert.equal(decimal18_6Equal(balance.pendingBalance, "150.000000"), true);
  });

  it("isolates tenants and aggregates company summary per currency", async () => {
    const companyA = await seedDisposableCompany(`Summary A ${Date.now()}`);
    const companyB = await seedDisposableCompany(`Summary B ${Date.now()}`);
    const a1 = await seedObligation({ companyId: companyA, amount: "100.000000" });
    await billingFinancialTransferService.registerPayment({
      companyId: companyA,
      billingFinancialObligationId: a1.obligation.id,
      amount: "100.000000",
      currency: "USD",
      effectiveAt: new Date("2040-02-14T00:00:00.000Z"),
      idempotencyKey: `sum-a-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const b1 = await seedObligation({ companyId: companyB, amount: "50.000000" });

    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId: companyB,
          billingFinancialObligationId: a1.obligation.id,
          amount: "1.000000",
          currency: "USD",
          effectiveAt: new Date("2040-02-14T00:00:00.000Z"),
          idempotencyKey: `sum-x-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_OBLIGATION_NOT_FOUND",
    );

    const summaryA = await billingFinancialTransferService.getCompanyFinancialSummary({
      companyId: companyA,
      referenceNow: new Date("2040-02-15T00:00:00.000Z"),
    });
    assert.equal(summaryA.length, 1);
    assert.equal(summaryA[0]?.currency, "USD");
    assert.equal(summaryA[0]?.statusCounts.PAID, 1);

    const summaryB = await billingFinancialTransferService.getCompanyFinancialSummary({
      companyId: companyB,
    });
    assert.equal(summaryB[0]?.statusCounts.PENDING, 1);
    assert.ok(b1.obligation.id);
  });

  it("preserves near-max DECIMAL(18,6) payment amounts end to end", async () => {
    const maxAmount = "999999999999.999999";
    const companyId = await seedDisposableCompany(`Pay max ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: maxAmount });
    const payment = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: maxAmount,
      currency: "USD",
      effectiveAt: new Date("2040-02-18T00:00:00.000Z"),
      idempotencyKey: `max-pay-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const row = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, payment.movement.id)
      .query(`
        SELECT CONVERT(VARCHAR(40), amount) AS amount FROM dbo.billing_financial_transfer_movements WHERE id = @id
      `);
    assert.equal(String(row.recordset[0].amount), maxAmount);
  });
});