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
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import {
  isSqlTransientConcurrencyError,
} from "../../utils/sql-server-errors";
import { decimal18_6Equal } from "../../utils/billing/commercial-benefit-decimal";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const ACTOR_USER_ID = "00000000-0000-4000-8000-000000000099";
const OTHER_ACTOR_USER_ID = "00000000-0000-4000-8000-000000000098";
/** Server-authoritative payment effective times must not be in the future. */
const pastEffectiveAt = (millisecondsAgo = 120_000): Date => new Date(Date.now() - millisecondsAgo);

const domainErrorCode = (error: unknown): string | null => {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  const code = (error as { code: unknown }).code;
  return typeof code === "string" ? code : null;
};

const expectDomainCode = (error: unknown, expected: string): boolean =>
  domainErrorCode(error) === expected;

const retryLoserAfterTransient = async (input: {
  failure: unknown;
  loserCall: () => Promise<unknown>;
  expectedDomainCode: string;
}): Promise<void> => {
  if (isSqlTransientConcurrencyError(input.failure)) {
    await assert.rejects(
      input.loserCall,
      (error: unknown) => expectDomainCode(error, input.expectedDomainCode),
    );
    return;
  }
  assert.ok(expectDomainCode(input.failure, input.expectedDomainCode));
};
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

  const seedAdditionalObligation = async (input: {
    companyId: string;
    subscriptionId: string;
    termId: string;
    amount: string;
    contractPeriodStart: Date;
    contractPeriodEnd: Date;
    dueAt?: Date;
    referenceNow?: Date;
  }) => {
    const created = await billingFinancialObligationService.generateFinancialObligation({
      companyId: input.companyId,
      billingSubscriptionId: input.subscriptionId,
      billingSubscriptionTermId: input.termId,
      contractPeriodStart: input.contractPeriodStart,
      contractPeriodEnd: input.contractPeriodEnd,
      dueAt: input.dueAt ?? input.contractPeriodEnd,
      referenceNow: input.referenceNow ?? new Date("2040-03-01T12:00:00.000Z"),
    });
    return created.obligation;
  };

  before(async () => {
    ephemeral = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(ephemeral);
    await seedBillingLaunchPlan({ strictInitialPrice: true });
    await getPool()
      .request()
      .input("userId", sql.UniqueIdentifier, ACTOR_USER_ID)
      .input("otherUserId", sql.UniqueIdentifier, OTHER_ACTOR_USER_ID)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE id = @userId)
        BEGIN
          INSERT INTO dbo.users (id, name, email, password_hash, role, active)
          VALUES (@userId, N'Transfer Actor', N'transfer-actor@test.local', N'x', N'ADMIN', 1);
        END
        IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE id = @otherUserId)
        BEGIN
          INSERT INTO dbo.users (id, name, email, password_hash, role, active)
          VALUES (@otherUserId, N'Transfer Actor 2', N'transfer-actor-2@test.local', N'x', N'ADMIN', 1);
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
      effectiveAt: pastEffectiveAt(300_000),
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
      effectiveAt: pastEffectiveAt(280_000),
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
          effectiveAt: pastEffectiveAt(260_000),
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
          effectiveAt: pastEffectiveAt(260_000),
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
          effectiveAt: pastEffectiveAt(260_000),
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
      effectiveAt: pastEffectiveAt(250_000),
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
      effectiveAt: pastEffectiveAt(240_000),
      recordedByUserId: ACTOR_USER_ID,
    };
    const raceA = {
      ...base,
      amount: "60.000000",
      idempotencyKey: `race-a-${randomUUID()}`,
    };
    const raceB = {
      ...base,
      amount: "60.000000",
      idempotencyKey: `race-b-${randomUUID()}`,
    };
    const results = await Promise.allSettled([
      billingFinancialTransferService.registerPayment(raceA),
      billingFinancialTransferService.registerPayment(raceB),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const rejectedIndex = results.findIndex((r) => r.status === "rejected");
    assert.ok(rejectedIndex >= 0);
    const failure = results[rejectedIndex]?.status === "rejected" ? results[rejectedIndex].reason : null;
    const loserPayload = rejectedIndex === 0 ? raceA : raceB;
    await retryLoserAfterTransient({
      failure,
      loserCall: () => billingFinancialTransferService.registerPayment(loserPayload),
      expectedDomainCode: "BILLING_FINANCIAL_PAYMENT_EXCEEDS_BALANCE",
    });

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
      effectiveAt: pastEffectiveAt(220_000),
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
      effectiveAt: pastEffectiveAt(210_000),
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
      effectiveAt: pastEffectiveAt(200_000),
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
          effectiveAt: pastEffectiveAt(200_000),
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
      effectiveAt: pastEffectiveAt(190_000),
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

  it("rejects future payment effective dates using server time", async () => {
    const companyId = await seedDisposableCompany(`Future pay ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "10.000000" });
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: obligation.id,
          amount: "5.000000",
          currency: "USD",
          effectiveAt: new Date(Date.now() + 86_400_000),
          idempotencyKey: `future-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_EFFECTIVE_AT_FUTURE",
    );
  });

  it("rejects idempotent replays with a different recorded actor", async () => {
    const companyId = await seedDisposableCompany(`Actor idem ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "40.000000" });
    const key = `actor-idem-${randomUUID()}`;
    const payload = {
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "10.000000",
      currency: "USD" as const,
      effectiveAt: pastEffectiveAt(180_000),
      idempotencyKey: key,
      recordedByUserId: ACTOR_USER_ID,
    };
    await billingFinancialTransferService.registerPayment(payload);
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          ...payload,
          recordedByUserId: OTHER_ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY",
    );
  });

  it("rejects reusing an idempotency key across obligations in the same company", async () => {
    const companyId = await seedDisposableCompany(`Cross ob ${Date.now()}`);
    const first = await seedObligation({ companyId, amount: "30.000000" });
    const second = await seedAdditionalObligation({
      companyId,
      subscriptionId: first.subscriptionId,
      termId: first.term.id,
      amount: "30.000000",
      contractPeriodStart: new Date("2040-03-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2040-04-01T00:00:00.000Z"),
    });
    const key = `cross-obl-${randomUUID()}`;
    await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: first.obligation.id,
      amount: "5.000000",
      currency: "USD",
      effectiveAt: pastEffectiveAt(170_000),
      idempotencyKey: key,
      recordedByUserId: ACTOR_USER_ID,
    });
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: second.id,
          amount: "5.000000",
          currency: "USD",
          effectiveAt: pastEffectiveAt(170_000),
          idempotencyKey: key,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY",
    );
  });

  it("validates max lengths for references, notes and reversal reasons", async () => {
    const companyId = await seedDisposableCompany(`Lengths ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "20.000000" });
    const long = "x".repeat(501);
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: obligation.id,
          amount: "5.000000",
          currency: "USD",
          effectiveAt: pastEffectiveAt(160_000),
          idempotencyKey: `len-p-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
          notes: long,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_NOTES_TOO_LONG",
    );
    const payment = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "5.000000",
      currency: "USD",
      effectiveAt: pastEffectiveAt(150_000),
      idempotencyKey: `len-ok-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerReversal({
          companyId,
          billingFinancialObligationId: obligation.id,
          paymentMovementId: payment.movement.id,
          reversalReason: long,
          idempotencyKey: `len-r-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_REVERSAL_REASON_TOO_LONG",
    );
  });

  it("includes more than 200 obligations in company summary", async () => {
    const companyId = await seedDisposableCompany(`Bulk ${Date.now()}`);
    const seeded = await seedObligation({ companyId, amount: "1.000000" });
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      for (let i = 0; i < 200; i += 1) {
        const monthIndex = i % 12;
        const year = 2050 + Math.floor(i / 12);
        const contractPeriodStart = new Date(Date.UTC(year, monthIndex, 1));
        const contractPeriodEnd = new Date(Date.UTC(year, monthIndex + 1, 1));
        await billingFinancialObligationRepository.insertInTransaction(transaction, {
          companyId,
          billingSubscriptionId: seeded.subscriptionId,
          billingSubscriptionTermId: seeded.term.id,
          contractPeriodStart,
          contractPeriodEnd,
          snapshotAgreedAmount: "1.000000",
          snapshotCurrency: "USD",
          dueAt: new Date(Date.UTC(year, monthIndex, 20)),
        });
      }
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
    const summary = await billingFinancialTransferService.getCompanyFinancialSummary({ companyId });
    const usd = summary.find((row) => row.currency === "USD");
    assert.ok(usd);
    assert.equal(usd.obligationCount, 201);
  });

  it("aggregates multiple currencies for the same company", async () => {
    const companyId = await seedDisposableCompany(`Multi ccy ${Date.now()}`);
    const base = await seedObligation({ companyId, amount: "100.000000" });
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      await billingFinancialObligationRepository.insertInTransaction(transaction, {
        companyId,
        billingSubscriptionId: base.subscriptionId,
        billingSubscriptionTermId: base.term.id,
        contractPeriodStart: new Date("2040-03-01T00:00:00.000Z"),
        contractPeriodEnd: new Date("2040-04-01T00:00:00.000Z"),
        snapshotAgreedAmount: "250.500000",
        snapshotCurrency: "ARS",
        dueAt: new Date("2040-03-20T00:00:00.000Z"),
      });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
    const summary = await billingFinancialTransferService.getCompanyFinancialSummary({ companyId });
    assert.equal(summary.length, 2);
    assert.equal(summary.find((row) => row.currency === "USD")?.obligationCount, 1);
    assert.equal(summary.find((row) => row.currency === "ARS")?.obligationCount, 1);
  });

  it("sums obligation originals above a single DECIMAL(18,6) limit in summary", async () => {
    const companyId = await seedDisposableCompany(`Sum wide ${Date.now()}`);
    const maxAmount = "999999999999.999999";
    const base = await seedObligation({ companyId, amount: maxAmount });
    await seedAdditionalObligation({
      companyId,
      subscriptionId: base.subscriptionId,
      termId: base.term.id,
      amount: maxAmount,
      contractPeriodStart: new Date("2040-03-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2040-04-01T00:00:00.000Z"),
    });
    const summary = await billingFinancialTransferService.getCompanyFinancialSummary({ companyId });
    const usd = summary.find((row) => row.currency === "USD");
    assert.ok(usd);
    assert.equal(usd.obligationCount, 2);
    assert.equal(usd.totalOriginalAmount, "1999999999999.999998");
  });

  it("serializes concurrent reversal attempts for the same payment", async () => {
    const companyId = await seedDisposableCompany(`Rev race ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "90.000000" });
    const payment = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "90.000000",
      currency: "USD",
      effectiveAt: pastEffectiveAt(130_000),
      idempotencyKey: `rev-pay-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const revA = {
      companyId,
      billingFinancialObligationId: obligation.id,
      paymentMovementId: payment.movement.id,
      reversalReason: "Race A",
      idempotencyKey: `rev-a-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    };
    const revB = {
      companyId,
      billingFinancialObligationId: obligation.id,
      paymentMovementId: payment.movement.id,
      reversalReason: "Race B",
      idempotencyKey: `rev-b-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    };
    const outcomes = await Promise.allSettled([
      billingFinancialTransferService.registerReversal(revA),
      billingFinancialTransferService.registerReversal(revB),
    ]);
    const ok = outcomes.filter((o) => o.status === "fulfilled");
    const bad = outcomes.filter((o) => o.status === "rejected");
    assert.equal(ok.length, 1);
    assert.equal(bad.length, 1);
    const rejectedIndex = outcomes.findIndex((o) => o.status === "rejected");
    assert.ok(rejectedIndex >= 0);
    const reason = outcomes[rejectedIndex]?.status === "rejected" ? outcomes[rejectedIndex].reason : null;
    const loserReversal = rejectedIndex === 0 ? revA : revB;
    await retryLoserAfterTransient({
      failure: reason,
      loserCall: () => billingFinancialTransferService.registerReversal(loserReversal),
      expectedDomainCode: "BILLING_FINANCIAL_PAYMENT_ALREADY_REVERSED",
    });
  });

  it("replays equivalent reversals and rejects incompatible idempotency payloads", async () => {
    const companyId = await seedDisposableCompany(`Rev idem ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "45.000000" });
    const payment = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "45.000000",
      currency: "USD",
      effectiveAt: pastEffectiveAt(125_000),
      idempotencyKey: `idem-pay-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const key = `rev-idem-${randomUUID()}`;
    const payload = {
      companyId,
      billingFinancialObligationId: obligation.id,
      paymentMovementId: payment.movement.id,
      reversalReason: "Same reason",
      idempotencyKey: key,
      recordedByUserId: ACTOR_USER_ID,
    };
    const first = await billingFinancialTransferService.registerReversal(payload);
    const second = await billingFinancialTransferService.registerReversal(payload);
    assert.equal(second.movement.id, first.movement.id);
    assert.equal(second.idempotentReplay, true);
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerReversal({
          ...payload,
          reversalReason: "Different reason",
        }),
      (error: unknown) =>
        expectDomainCode(error, "BILLING_FINANCIAL_MOVEMENT_INCOMPATIBLE_REPLAY"),
    );
  });

  it("does not persist movements when an enlisted transaction rolls back", async () => {
    const companyId = await seedDisposableCompany(`Ext tx ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "70.000000" });
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    const key = `ext-tx-${randomUUID()}`;
    try {
      await billingFinancialTransferService.registerPayment({
        companyId,
        billingFinancialObligationId: obligation.id,
        amount: "20.000000",
        currency: "USD",
        effectiveAt: pastEffectiveAt(115_000),
        idempotencyKey: key,
        recordedByUserId: ACTOR_USER_ID,
        enlistedTransaction: transaction,
      });
      await transaction.rollback();
    } catch {
      await transaction.rollback();
      throw new Error("unexpected failure during enlisted payment");
    }
    const afterRollback = await billingFinancialTransferService.listObligationMovements(
      companyId,
      obligation.id,
    );
    assert.equal(afterRollback.length, 0);
  });

  it("allows balance reads while a payment is in flight without breaking invariants", async () => {
    const companyId = await seedDisposableCompany(`Conc bal ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "120.000000" });
    const paymentPayload = {
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: "70.000000",
      currency: "USD" as const,
      effectiveAt: pastEffectiveAt(105_000),
      idempotencyKey: `conc-bal-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    };
    const outcomes = await Promise.allSettled([
      billingFinancialTransferService.registerPayment(paymentPayload),
      billingFinancialTransferService.getObligationBalance({
        companyId,
        billingFinancialObligationId: obligation.id,
      }),
    ]);
    for (const outcome of outcomes) {
      assert.equal(outcome.status, "fulfilled");
    }
    const balance = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
    });
    assert.equal(decimal18_6Equal(balance.netPaidAmount, "70.000000"), true);
  });

  it("aggregates net paid across payments and reversals using wide totals", async () => {
    const companyId = await seedDisposableCompany(`Net sum ${Date.now()}`);
    const base = await seedObligation({ companyId, amount: "500.000000" });
    const second = await seedAdditionalObligation({
      companyId,
      subscriptionId: base.subscriptionId,
      termId: base.term.id,
      amount: "500.000000",
      contractPeriodStart: new Date("2040-03-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2040-04-01T00:00:00.000Z"),
    });
    const payA = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: base.obligation.id,
      amount: "500.000000",
      currency: "USD",
      effectiveAt: pastEffectiveAt(100_000),
      idempotencyKey: `net-a-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: second.id,
      amount: "500.000000",
      currency: "USD",
      effectiveAt: pastEffectiveAt(99_000),
      idempotencyKey: `net-b-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    await billingFinancialTransferService.registerReversal({
      companyId,
      billingFinancialObligationId: base.obligation.id,
      paymentMovementId: payA.movement.id,
      reversalReason: "Undo A",
      idempotencyKey: `net-rev-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const summary = await billingFinancialTransferService.getCompanyFinancialSummary({ companyId });
    const usd = summary.find((row) => row.currency === "USD");
    assert.ok(usd);
    assert.equal(usd.obligationCount, 2);
    assert.equal(usd.totalOriginalAmount, "1000");
    assert.equal(usd.totalNetPaidAmount, "500");
    assert.equal(usd.totalPendingBalance, "500");
  });

  it("rejects payment amounts outside DECIMAL(18,6) range or scale", async () => {
    const companyId = await seedDisposableCompany(`Range ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: "10.000000" });
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: obligation.id,
          amount: "1000000000000.000000",
          currency: "USD",
          effectiveAt: pastEffectiveAt(95_000),
          idempotencyKey: `range-wh-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) => expectDomainCode(error, "BILLING_FINANCIAL_INVALID_AMOUNT"),
    );
    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: obligation.id,
          amount: "1.1234567",
          currency: "USD",
          effectiveAt: pastEffectiveAt(94_000),
          idempotencyKey: `range-scale-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) => expectDomainCode(error, "BILLING_FINANCIAL_INVALID_AMOUNT"),
    );
  });

  it("tracks wide historical payment totals through pay, reverse and second pay", async () => {
    const wideAmount = "800000000000.000000";
    const companyId = await seedDisposableCompany(`Wide pay ${Date.now()}`);
    const { obligation } = await seedObligation({ companyId, amount: wideAmount });
    const firstPay = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: wideAmount,
      currency: "USD",
      effectiveAt: pastEffectiveAt(90_000),
      idempotencyKey: `wide-p1-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    await billingFinancialTransferService.registerReversal({
      companyId,
      billingFinancialObligationId: obligation.id,
      paymentMovementId: firstPay.movement.id,
      reversalReason: "Revert wide",
      idempotencyKey: `wide-r1-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: obligation.id,
      amount: wideAmount,
      currency: "USD",
      effectiveAt: pastEffectiveAt(89_000),
      idempotencyKey: `wide-p2-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const balance = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
    });
    assert.equal(balance.totalPayments, "1600000000000");
    assert.equal(balance.totalReversals, "800000000000");
    assert.equal(balance.netPaidAmount, "800000000000");
    assert.equal(balance.pendingBalance, "0");
    assert.equal(balance.status, "PAID");
  });

  it("aggregates three near-max obligations in summary with wide total original", async () => {
    const companyId = await seedDisposableCompany(`Triple max ${Date.now()}`);
    const maxAmount = "999999999999.999999";
    const base = await seedObligation({ companyId, amount: maxAmount });
    await seedAdditionalObligation({
      companyId,
      subscriptionId: base.subscriptionId,
      termId: base.term.id,
      amount: maxAmount,
      contractPeriodStart: new Date("2040-03-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2040-04-01T00:00:00.000Z"),
    });
    await seedAdditionalObligation({
      companyId,
      subscriptionId: base.subscriptionId,
      termId: base.term.id,
      amount: maxAmount,
      contractPeriodStart: new Date("2040-04-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2040-05-01T00:00:00.000Z"),
    });
    const summary = await billingFinancialTransferService.getCompanyFinancialSummary({ companyId });
    const usd = summary.find((row) => row.currency === "USD");
    assert.ok(usd);
    assert.equal(usd.obligationCount, 3);
    assert.equal(usd.totalOriginalAmount, "2999999999999.999997");
  });

  it("runs concurrent obligation generation, payment and company summary", async () => {
    const companyId = await seedDisposableCompany(`Conc mix ${Date.now()}`);
    const base = await seedObligation({ companyId, amount: "50.000000" });
    const periodStart = new Date("2040-05-01T00:00:00.000Z");
    const periodEnd = new Date("2040-06-01T00:00:00.000Z");
    const outcomes = await Promise.allSettled([
      billingFinancialObligationService.generateFinancialObligation({
        companyId,
        billingSubscriptionId: base.subscriptionId,
        billingSubscriptionTermId: base.term.id,
        contractPeriodStart: periodStart,
        contractPeriodEnd: periodEnd,
        dueAt: new Date("2040-05-20T00:00:00.000Z"),
        referenceNow: new Date("2040-05-01T12:00:00.000Z"),
      }),
      billingFinancialTransferService.registerPayment({
        companyId,
        billingFinancialObligationId: base.obligation.id,
        amount: "10.000000",
        currency: "USD",
        effectiveAt: pastEffectiveAt(88_000),
        idempotencyKey: `conc-mix-pay-${randomUUID()}`,
        recordedByUserId: ACTOR_USER_ID,
      }),
      billingFinancialTransferService.getCompanyFinancialSummary({ companyId }),
    ]);
    assert.equal(
      outcomes.filter((entry) => entry.status === "fulfilled").length,
      3,
    );
  });

  it("serializes concurrent payments on different obligations of the same company", async () => {
    const companyId = await seedDisposableCompany(`Conc dual ${Date.now()}`);
    const first = await seedObligation({ companyId, amount: "40.000000" });
    const second = await seedAdditionalObligation({
      companyId,
      subscriptionId: first.subscriptionId,
      termId: first.term.id,
      amount: "40.000000",
      contractPeriodStart: new Date("2040-03-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2040-04-01T00:00:00.000Z"),
    });
    const payA = {
      companyId,
      billingFinancialObligationId: first.obligation.id,
      amount: "40.000000",
      currency: "USD" as const,
      effectiveAt: pastEffectiveAt(87_000),
      idempotencyKey: `dual-a-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    };
    const payB = {
      companyId,
      billingFinancialObligationId: second.id,
      amount: "40.000000",
      currency: "USD" as const,
      effectiveAt: pastEffectiveAt(86_000),
      idempotencyKey: `dual-b-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    };
    const results = await Promise.allSettled([
      billingFinancialTransferService.registerPayment(payA),
      billingFinancialTransferService.registerPayment(payB),
    ]);
    assert.equal(results.every((entry) => entry.status === "fulfilled"), true);
    const summary = await billingFinancialTransferService.getCompanyFinancialSummary({ companyId });
    const usd = summary.find((row) => row.currency === "USD");
    assert.equal(usd?.statusCounts.PAID, 2);
    assert.equal(usd?.totalNetPaidAmount, "80");
  });

  it("treats due-at instant as not overdue until after the due timestamp", async () => {
    const companyId = await seedDisposableCompany(`Due edge ${Date.now()}`);
    const dueAt = new Date("2055-06-15T12:00:00.000Z");
    const { obligation } = await seedObligation({ companyId, amount: "33.000000", dueAt });
    const atDue = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
      referenceNow: dueAt,
    });
    assert.equal(atDue.isOverdue, false);
    const afterDue = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: obligation.id,
      referenceNow: new Date(dueAt.getTime() + 1),
    });
    assert.equal(afterDue.status, "OVERDUE");
  });
});