/**
 * DIN-634 Fase 1.2 — financial obligation generation and query (ephemeral SQL only).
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
import { billingCompanyExemptionAdminService } from "./billing-company-exemption-admin.service";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialObligationService } from "./billing-financial-obligation.service";
import { billingNegotiatedContractService } from "./billing-negotiated-contract.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { isSqlTransientConcurrencyError } from "../../utils/sql-server-errors";
import {
  addUtcBillingPeriodEnd,
} from "../../utils/billing/billing-financial-obligation-period";
import {
  decimal18_6Equal,
  quantizeToSqlDecimal18_6,
} from "../../utils/billing/commercial-benefit-decimal";
import { launchPlanFixedMonthlyUsd } from "../../utils/billing/launch-plan-contract";
import { BILLING_LAUNCH_INCLUDED_SEAT_MAX, BILLING_LAUNCH_INCLUDED_SEAT_MIN } from "../../constants/billing-launch-plan";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const ACTOR_USER_ID = "00000000-0000-0000-0000-000000000099";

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

const paidSubscription = async (input: {
  companyId: string;
  agreedAmount: string;
  billingPeriod?: "MONTHLY" | "YEARLY";
  effectiveFrom?: Date;
  commercialBenefit?: {
    kind: "PERCENT_DISCOUNT";
    baseAmount: string;
    discountPercent: string | null;
    discountAmount: string | null;
    reason: string;
  } | null;
  contractKind?: "STANDARD_PAID" | "STANDARD_TRIAL";
  termEffectiveTo?: Date | null;
}) => {
  const plan = await billingCatalogService.createPlan({
    planCode: `OBL_${Date.now().toString(36)}_${randomUUID().slice(0, 4)}`,
    displayName: "Obligation test plan",
    planKind: "CUSTOM",
  });
  const effectiveFrom = input.effectiveFrom ?? new Date("2030-01-01T00:00:00.000Z");
  const termEffectiveTo =
    input.termEffectiveTo ??
    (input.contractKind === "STANDARD_TRIAL"
      ? new Date(effectiveFrom.getTime() + 14 * 24 * 60 * 60 * 1000)
      : null);
  return billingSubscriptionService.createAdminSubscription({
    companyId: input.companyId,
    billingPlanId: plan.id,
    effectiveFrom,
    effectiveTo: input.contractKind === "STANDARD_TRIAL" ? termEffectiveTo : null,
    initialTerms: {
      agreedAmount: input.agreedAmount,
      currency: "USD",
      billingPeriod: input.billingPeriod ?? "MONTHLY",
      seatMin: 1,
      seatMax: 50,
      effectiveFrom,
      effectiveTo: termEffectiveTo,
      contractKind: input.contractKind ?? "STANDARD_PAID",
      commercialBenefit: input.commercialBenefit ?? null,
      createdByUserId: ACTOR_USER_ID,
    },
  });
};

describeEphemeral("billing financial obligation service ephemeral", () => {
  let ephemeral: EphemeralBillingExemptionHandle;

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
          VALUES (@userId, N'Obligation Actor', N'obligation-actor@test.local', N'x', N'ADMIN', 1);
        END
      `);
  });

  after(async () => {
    await destroyEphemeralBillingExemptionDatabase(ephemeral);
    assert.equal(ephemeral.evidence.destroyed, true);
  });

  it("generates a valid obligation from contractual terms", async () => {
    const companyId = await seedDisposableCompany(`Obl gen ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "1200.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const periodStart = new Date("2030-02-01T00:00:00.000Z");
    const periodEnd = new Date("2030-03-01T00:00:00.000Z");
    const dueAt = new Date("2030-02-10T00:00:00.000Z");

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: periodStart,
      contractPeriodEnd: periodEnd,
      dueAt,
      createdByUserId: ACTOR_USER_ID,
    });

    assert.equal(result.idempotentReplay, false);
    assert.equal(
      decimal18_6Equal(result.obligation.snapshotAgreedAmount, "1200.000000"),
      true,
    );
    assert.equal(result.obligation.snapshotCurrency, "USD");
  });

  it("preserves six-decimal snapshot precision end to end", async () => {
    const companyId = await seedDisposableCompany(`Obl decimal ${Date.now()}`);
    const amount = "1200.123456";
    const sub = await paidSubscription({ companyId, agreedAmount: amount });
    const term = sub.terms[0];
    assert.ok(term);

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2033-01-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2033-02-01T00:00:00.000Z"),
      dueAt: new Date("2033-01-08T00:00:00.000Z"),
    });

    assert.equal(quantizeToSqlDecimal18_6(result.obligation.snapshotAgreedAmount), amount);
    const row = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, result.obligation.id)
      .query(`
        SELECT CONVERT(VARCHAR(40), snapshot_agreed_amount) AS snapshot_agreed_amount
        FROM dbo.billing_financial_obligations WHERE id = @id
      `);
    assert.equal(String(row.recordset[0].snapshot_agreed_amount), amount);
  });

  it("allows obligation generation when period start is on the current UTC day", async () => {
    const referenceNow = new Date("2030-09-15T18:45:00.123Z");
    const companyId = await seedDisposableCompany(`Obl sameday ${Date.now()}`);
    const sub = await paidSubscription({
      companyId,
      agreedAmount: "100.000000",
      effectiveFrom: new Date("2030-09-15T00:00:00.000Z"),
    });
    const term = sub.terms[0];
    assert.ok(term);

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2030-09-15T00:00:00.000Z"),
      contractPeriodEnd: new Date("2030-10-15T00:00:00.000Z"),
      dueAt: new Date("2030-09-20T00:00:00.000Z"),
      referenceNow,
    });
    assert.equal(result.idempotentReplay, false);
  });

  it("rejects retroactive debt for pre-existing contracts (March period in June)", async () => {
    const contractStart = new Date("2030-03-01T00:00:00.000Z");
    const referenceNow = new Date("2030-06-20T15:00:00.000Z");
    const companyId = await seedDisposableCompany(`Obl no backfill ${Date.now()}`);
    const sub = await paidSubscription({
      companyId,
      agreedAmount: "500.000000",
      effectiveFrom: contractStart,
    });
    const term = sub.terms[0];
    assert.ok(term);

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: sub.id,
          billingSubscriptionTermId: term.id,
          contractPeriodStart: contractStart,
          contractPeriodEnd: new Date("2030-04-01T00:00:00.000Z"),
          dueAt: new Date("2030-03-10T00:00:00.000Z"),
          referenceNow,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_RETROACTIVE_PERIOD",
    );
  });

  it("preserves DECIMAL(18,6) near-max agreed amounts end to end", async () => {
    const maxAmount = "999999999999.999999";
    const companyId = await seedDisposableCompany(`Obl max decimal ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: maxAmount });
    const term = sub.terms[0];
    assert.ok(term);

    const termRow = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, term.id)
      .query(`
        SELECT CONVERT(VARCHAR(40), agreed_amount) AS agreed_amount
        FROM dbo.billing_subscription_terms WHERE id = @id
      `);
    assert.equal(String(termRow.recordset[0].agreed_amount), maxAmount);

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2036-01-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2036-02-01T00:00:00.000Z"),
      dueAt: new Date("2036-01-12T00:00:00.000Z"),
    });
    assert.equal(quantizeToSqlDecimal18_6(result.obligation.snapshotAgreedAmount), maxAmount);
  });

  it("accepts month-end monthly contract windows without calendar overflow", async () => {
    const periodStart = new Date("2030-01-31T00:00:00.000Z");
    const periodEnd = addUtcBillingPeriodEnd("MONTHLY", periodStart);
    const companyId = await seedDisposableCompany(`Obl monthend ${Date.now()}`);
    const sub = await paidSubscription({
      companyId,
      agreedAmount: "90.000000",
      effectiveFrom: periodStart,
    });
    const term = sub.terms[0];
    assert.ok(term);

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: periodStart,
      contractPeriodEnd: periodEnd,
      dueAt: new Date("2030-02-05T00:00:00.000Z"),
    });
    assert.equal(periodEnd.toISOString(), "2030-02-28T00:00:00.000Z");
    assert.equal(result.idempotentReplay, false);
  });

  it("rejects ambiguous monthly windows that are not one calendar month", async () => {
    const companyId = await seedDisposableCompany(`Obl window ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "50.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: sub.id,
          billingSubscriptionTermId: term.id,
          contractPeriodStart: new Date("2030-10-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2030-10-31T00:00:00.000Z"),
          dueAt: new Date("2030-10-05T00:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === "BILLING_FINANCIAL_BILLING_PERIOD_WINDOW_MISMATCH",
    );
  });

  it("replays a historical obligation after the company becomes exempt", async () => {
    const companyId = await seedDisposableCompany(`Obl hist replay ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "440.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const payload = {
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2033-03-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2033-04-01T00:00:00.000Z"),
      dueAt: new Date("2033-03-06T00:00:00.000Z"),
    };

    const first = await billingFinancialObligationService.generateFinancialObligation(payload);
    await billingCompanyExemptionAdminService.grantPermanentExemption({
      companyId,
      exemptionReason: "Historical replay regression",
      actorUserId: ACTOR_USER_ID,
    });

    const replay = await billingFinancialObligationService.generateFinancialObligation({
      ...payload,
      referenceNow: new Date("2033-05-01T12:00:00.000Z"),
    });
    assert.equal(replay.obligation.id, first.obligation.id);
    assert.equal(replay.idempotentReplay, true);
  });

  it("generates obligations for paid terms after a trial term is superseded", async () => {
    const launch = await seedBillingLaunchPlan({ strictInitialPrice: true });
    assert.ok(launch.priceId);
    const companyId = await seedDisposableCompany(`Obl trial convert ${Date.now()}`);
    const trialStart = new Date("2034-05-01T00:00:00.000Z");
    const trialEnd = new Date("2034-06-01T00:00:00.000Z");
    const trialSub = await paidSubscription({
      companyId,
      agreedAmount: "1.000000",
      contractKind: "STANDARD_TRIAL",
      effectiveFrom: trialStart,
      termEffectiveTo: trialEnd,
    });
    await billingSubscriptionService.finalizeSubscription({
      subscriptionId: trialSub.id,
      finalStatus: "ENDED",
      endedAt: trialEnd,
      effectiveTo: trialEnd,
    });

    const paidFrom = new Date("2034-06-01T00:00:00.000Z");
    const paidSub = await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: launch.planId,
      billingPlanTierId: launch.tierId,
      effectiveFrom: paidFrom,
      initialTerms: {
        agreedAmount: launchPlanFixedMonthlyUsd(),
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: BILLING_LAUNCH_INCLUDED_SEAT_MIN,
        seatMax: BILLING_LAUNCH_INCLUDED_SEAT_MAX,
        billingPlanPriceId: launch.priceId,
        effectiveFrom: paidFrom,
        contractKind: "STANDARD_PAID",
        createdByUserId: ACTOR_USER_ID,
      },
    });

    const paidTerm = paidSub.terms[0];
    assert.ok(paidTerm);

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: paidSub.id,
      billingSubscriptionTermId: paidTerm.id,
      contractPeriodStart: new Date("2034-07-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2034-08-01T00:00:00.000Z"),
      dueAt: new Date("2034-07-09T00:00:00.000Z"),
    });
    assert.equal(result.idempotentReplay, false);
    assert.equal(
      decimal18_6Equal(result.obligation.snapshotAgreedAmount, launchPlanFixedMonthlyUsd()),
      true,
    );
  });

  it("replays an equivalent generation request", async () => {
    const companyId = await seedDisposableCompany(`Obl replay ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "800.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const payload = {
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2030-04-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2030-05-01T00:00:00.000Z"),
      dueAt: new Date("2030-04-12T00:00:00.000Z"),
    };

    const first = await billingFinancialObligationService.generateFinancialObligation(payload);
    const second = await billingFinancialObligationService.generateFinancialObligation(payload);
    assert.equal(first.obligation.id, second.obligation.id);
    assert.equal(second.idempotentReplay, true);

    const count = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WHERE company_id = @companyId
      `);
    assert.equal(Number(count.recordset[0].c), 1);
  });

  it("rejects incompatible replay for the same contract period", async () => {
    const companyId = await seedDisposableCompany(`Obl incompatible ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "650.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2030-06-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2030-07-01T00:00:00.000Z"),
      dueAt: new Date("2030-06-10T00:00:00.000Z"),
    });

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: sub.id,
          billingSubscriptionTermId: term.id,
          contractPeriodStart: new Date("2030-06-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2030-07-01T00:00:00.000Z"),
          dueAt: new Date("2030-06-20T00:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === "BILLING_FINANCIAL_OBLIGATION_INCOMPATIBLE_REPLAY",
    );
  });

  it("allows consecutive contract periods but rejects overlaps", async () => {
    const companyId = await seedDisposableCompany(`Obl periods ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "400.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2030-08-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2030-09-01T00:00:00.000Z"),
      dueAt: new Date("2030-08-08T00:00:00.000Z"),
    });

    await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2030-09-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2030-10-01T00:00:00.000Z"),
      dueAt: new Date("2030-09-08T00:00:00.000Z"),
    });

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: sub.id,
          billingSubscriptionTermId: term.id,
          contractPeriodStart: new Date("2030-08-15T00:00:00.000Z"),
          contractPeriodEnd: new Date("2030-09-15T00:00:00.000Z"),
          dueAt: new Date("2030-08-20T00:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === "BILLING_FINANCIAL_BILLING_PERIOD_WINDOW_MISMATCH",
    );

    const overlapCompanyId = await seedDisposableCompany(`Obl overlap seed ${Date.now()}`);
    const overlapSub = await paidSubscription({
      companyId: overlapCompanyId,
      agreedAmount: "400.000000",
    });
    const overlapTerm = overlapSub.terms[0];
    assert.ok(overlapTerm);
    const overlapPool = getPool();
    const overlapTx = new sql.Transaction(overlapPool);
    await overlapTx.begin();
    try {
      await billingFinancialObligationRepository.insertInTransaction(overlapTx, {
        companyId: overlapCompanyId,
        billingSubscriptionId: overlapSub.id,
        billingSubscriptionTermId: overlapTerm.id,
        contractPeriodStart: new Date("2030-08-15T00:00:00.000Z"),
        contractPeriodEnd: new Date("2030-09-15T00:00:00.000Z"),
        snapshotAgreedAmount: "400.000000",
        snapshotCurrency: "USD",
        dueAt: new Date("2030-08-20T00:00:00.000Z"),
      });
      await overlapTx.commit();
    } catch (error) {
      await overlapTx.rollback();
      throw error;
    }

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId: overlapCompanyId,
          billingSubscriptionId: overlapSub.id,
          billingSubscriptionTermId: overlapTerm.id,
          contractPeriodStart: new Date("2030-08-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2030-09-01T00:00:00.000Z"),
          dueAt: new Date("2030-08-08T00:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_OBLIGATION_PERIOD_OVERLAP",
    );
  });

  it("preserves historical snapshots after the term price changes", async () => {
    const companyId = await seedDisposableCompany(`Obl snapshot ${Date.now()}`);
    const created = await paidSubscription({ companyId, agreedAmount: "300.000000" });
    const term = created.terms[0];
    assert.ok(term);

    const first = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: created.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2030-11-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2030-12-01T00:00:00.000Z"),
      dueAt: new Date("2030-11-05T00:00:00.000Z"),
    });
    assert.equal(decimal18_6Equal(first.obligation.snapshotAgreedAmount, "300.000000"), true);

    await billingNegotiatedContractService.modifyContractualTerms({
      subscriptionId: created.id,
      companyId,
      agreedAmount: "999.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      seatMin: 1,
      seatMax: 50,
      effectiveFrom: new Date("2030-12-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
    });

    const stored = await billingFinancialObligationService.getFinancialObligationById(
      companyId,
      first.obligation.id,
    );
    assert.equal(decimal18_6Equal(stored.snapshotAgreedAmount, "300.000000"), true);

    const currentTerms = await billingSubscriptionService.getCurrentTerms(
      created.id,
      new Date("2030-12-15T00:00:00.000Z"),
    );
    assert.ok(currentTerms);
    const next = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: created.id,
      billingSubscriptionTermId: currentTerms.id,
      contractPeriodStart: new Date("2030-12-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2031-01-01T00:00:00.000Z"),
      dueAt: new Date("2030-12-08T00:00:00.000Z"),
    });
    assert.equal(decimal18_6Equal(next.obligation.snapshotAgreedAmount, "999.000000"), true);
  });

  it("supports yearly contractual periods", async () => {
    const companyId = await seedDisposableCompany(`Obl yearly ${Date.now()}`);
    const sub = await paidSubscription({
      companyId,
      agreedAmount: "12000.000000",
      billingPeriod: "YEARLY",
    });
    const term = sub.terms[0];
    assert.ok(term);

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2031-01-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2032-01-01T00:00:00.000Z"),
      dueAt: new Date("2031-01-20T00:00:00.000Z"),
    });
    assert.equal(decimal18_6Equal(result.obligation.snapshotAgreedAmount, "12000.000000"), true);
  });

  it("rejects trial terms and permanent exemptions", async () => {
    const trialCompany = await seedDisposableCompany(`Obl trial ${Date.now()}`);
    const trialSub = await paidSubscription({
      companyId: trialCompany,
      agreedAmount: "100.000000",
      contractKind: "STANDARD_TRIAL",
    });
    const trialTerm = trialSub.terms[0];
    assert.ok(trialTerm);
    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId: trialCompany,
          billingSubscriptionId: trialSub.id,
          billingSubscriptionTermId: trialTerm.id,
          contractPeriodStart: new Date("2031-03-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2031-04-01T00:00:00.000Z"),
          dueAt: new Date("2031-03-05T00:00:00.000Z"),
          referenceNow: new Date("2031-03-01T12:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_TRIAL_NOT_BILLABLE",
    );

    const exemptCompanyId = await seedDisposableCompany(`Obl exempt ${Date.now()}`);
    await billingCompanyExemptionAdminService.grantPermanentExemption({
      companyId: exemptCompanyId,
      exemptionReason: "Obligation integration test",
      actorUserId: ACTOR_USER_ID,
    });
    const exemptSub = await paidSubscription({
      companyId: exemptCompanyId,
      agreedAmount: "150.000000",
    });
    const exemptTerm = exemptSub.terms[0];
    assert.ok(exemptTerm);
    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId: exemptCompanyId,
          billingSubscriptionId: exemptSub.id,
          billingSubscriptionTermId: exemptTerm.id,
          contractPeriodStart: new Date("2031-05-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2031-06-01T00:00:00.000Z"),
          dueAt: new Date("2031-05-06T00:00:00.000Z"),
          referenceNow: new Date("2031-05-01T12:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_NOT_PAYMENT_ELIGIBLE",
    );
  });

  it("applies commercial benefit amounts to the snapshot", async () => {
    const companyId = await seedDisposableCompany(`Obl benefit ${Date.now()}`);
    const sub = await paidSubscription({
      companyId,
      agreedAmount: "90.000000",
      commercialBenefit: {
        kind: "PERCENT_DISCOUNT",
        baseAmount: "100.000000",
        discountPercent: "10.000000",
        discountAmount: null,
        reason: "Launch benefit",
      },
    });
    const term = sub.terms[0];
    assert.ok(term);

    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2031-07-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2031-08-01T00:00:00.000Z"),
      dueAt: new Date("2031-07-06T00:00:00.000Z"),
    });
    assert.equal(decimal18_6Equal(result.obligation.snapshotAgreedAmount, "90.000000"), true);
  });

  it("rejects legacy terms without contract_kind and retroactive periods by default", async () => {
    const companyId = await seedDisposableCompany(`Obl legacy ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "200.000000" });
    const term = sub.terms[0];
    assert.ok(term);
    await getPool()
      .request()
      .input("termId", sql.UniqueIdentifier, term.id)
      .query(`
        UPDATE dbo.billing_subscription_terms
        SET effective_to = '2031-08-31T23:59:59.999Z'
        WHERE id = @termId;
      `);

    const legacyTermId = randomUUID();
    await getPool()
      .request()
      .input("termId", sql.UniqueIdentifier, legacyTermId)
      .input("subId", sql.UniqueIdentifier, sub.id)
      .query(`
        INSERT INTO dbo.billing_subscription_terms (
          id, billing_subscription_id, agreed_amount, currency, billing_period,
          price_kind, seat_min, seat_max, effective_from, contract_kind
        )
        VALUES (
          @termId, @subId, 180.000000, N'USD', N'MONTHLY', N'REGULAR', 1, 10,
          '2031-09-01T00:00:00.000Z', NULL
        );
      `);

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: sub.id,
          billingSubscriptionTermId: legacyTermId,
          contractPeriodStart: new Date("2031-09-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2031-10-01T00:00:00.000Z"),
          dueAt: new Date("2031-09-10T00:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_LEGACY_TERM",
    );

  });

  it("rejects new obligations for cancelled contractual terms", async () => {
    const companyId = await seedDisposableCompany(`Obl cancelled term ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "310.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    await getPool()
      .request()
      .input("termId", sql.UniqueIdentifier, term.id)
      .input("cancelledAt", sql.DateTime2, new Date("2038-01-01T00:00:00.000Z"))
      .query(`
        UPDATE dbo.billing_subscription_terms
        SET cancelled_at = @cancelledAt
        WHERE id = @termId
      `);

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: sub.id,
          billingSubscriptionTermId: term.id,
          contractPeriodStart: new Date("2038-02-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2038-03-01T00:00:00.000Z"),
          dueAt: new Date("2038-02-08T00:00:00.000Z"),
          referenceNow: new Date("2038-02-01T12:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_TERM_CANCELLED",
    );
  });

  it("still replays obligations after the contractual term is cancelled", async () => {
    const companyId = await seedDisposableCompany(`Obl cancelled replay ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "318.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const payload = {
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2038-04-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2038-05-01T00:00:00.000Z"),
      dueAt: new Date("2038-04-08T00:00:00.000Z"),
      referenceNow: new Date("2038-04-01T12:00:00.000Z"),
    };

    const first = await billingFinancialObligationService.generateFinancialObligation(payload);
    await getPool()
      .request()
      .input("termId", sql.UniqueIdentifier, term.id)
      .input("cancelledAt", sql.DateTime2, new Date("2038-04-10T00:00:00.000Z"))
      .query(`
        UPDATE dbo.billing_subscription_terms SET cancelled_at = @cancelledAt WHERE id = @termId
      `);

    const replay = await billingFinancialObligationService.generateFinancialObligation(payload);
    assert.equal(replay.obligation.id, first.obligation.id);
    assert.equal(replay.idempotentReplay, true);
  });

  it("rejects retroactive contract periods by default", async () => {
    const companyId = await seedDisposableCompany(`Obl retro ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "210.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: sub.id,
          billingSubscriptionTermId: term.id,
          contractPeriodStart: new Date("2020-01-01T00:00:00.000Z"),
          contractPeriodEnd: new Date("2020-02-01T00:00:00.000Z"),
          dueAt: new Date("2020-01-10T00:00:00.000Z"),
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_RETROACTIVE_PERIOD",
    );
  });

  it("isolates obligations by company tenant", async () => {
    const companyA = await seedDisposableCompany(`Obl tenant A ${Date.now()}`);
    const companyB = await seedDisposableCompany(`Obl tenant B ${Date.now()}`);
    const subA = await paidSubscription({ companyId: companyA, agreedAmount: "111.000000" });
    const termA = subA.terms[0];
    assert.ok(termA);

    const created = await billingFinancialObligationService.generateFinancialObligation({
      companyId: companyA,
      billingSubscriptionId: subA.id,
      billingSubscriptionTermId: termA.id,
      contractPeriodStart: new Date("2032-02-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2032-03-01T00:00:00.000Z"),
      dueAt: new Date("2032-02-05T00:00:00.000Z"),
    });

    await assert.rejects(
      () =>
        billingFinancialObligationService.getFinancialObligationById(
          companyB,
          created.obligation.id,
        ),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_OBLIGATION_NOT_FOUND",
    );

    const listB = await billingFinancialObligationService.listFinancialObligations({
      companyId: companyB,
    });
    assert.equal(listB.total, 0);
  });

  it("rolls back enlisted transactions on failure (atomicity)", async () => {
    const companyId = await seedDisposableCompany(`Obl atomic ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "250.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      await billingFinancialObligationService.generateFinancialObligation({
        companyId,
        billingSubscriptionId: sub.id,
        billingSubscriptionTermId: term.id,
        contractPeriodStart: new Date("2032-04-01T00:00:00.000Z"),
        contractPeriodEnd: new Date("2032-05-01T00:00:00.000Z"),
        dueAt: new Date("2032-04-06T00:00:00.000Z"),
        enlistedTransaction: transaction,
      });
      await transaction.rollback();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    const count = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WHERE company_id = @companyId
      `);
    assert.equal(Number(count.recordset[0].c), 0);
  });

  it("deduplicates concurrent generation for the same period", async () => {
    const companyId = await seedDisposableCompany(`Obl concurrent ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "333.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const payload = {
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: new Date("2032-06-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2032-07-01T00:00:00.000Z"),
      dueAt: new Date("2032-06-09T00:00:00.000Z"),
    };

    const run = async () => billingFinancialObligationService.generateFinancialObligation(payload);

    const results = await Promise.allSettled([run(), run(), run()]);
    const fulfilled = results.filter((entry) => entry.status === "fulfilled") as PromiseFulfilledResult<
      Awaited<ReturnType<typeof run>>
    >[];
    const rejected = results.filter((entry) => entry.status === "rejected");

    assert.equal(rejected.length, 0, "equivalent concurrent requests must not fail");

    assert.equal(fulfilled.length, 3);
    const ids = new Set(fulfilled.map((entry) => entry.value.obligation.id));
    assert.equal(ids.size, 1);

    const count = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WHERE company_id = @companyId
      `);
    assert.equal(Number(count.recordset[0].c), 1);
  });

  it("rejects concurrent overlapping periods without double debt", async () => {
    const companyId = await seedDisposableCompany(`Obl overlap race ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "222.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const base = {
      companyId,
      billingSubscriptionId: sub.id,
      billingSubscriptionTermId: term.id,
      dueAt: new Date("2035-05-06T00:00:00.000Z"),
    };

    const nonOverlappingPayload = {
      ...base,
      contractPeriodStart: new Date("2035-05-01T00:00:00.000Z"),
      contractPeriodEnd: new Date("2035-06-01T00:00:00.000Z"),
    };
    const overlappingPayload = {
      ...base,
      contractPeriodStart: new Date("2035-05-15T00:00:00.000Z"),
      contractPeriodEnd: new Date("2035-06-15T00:00:00.000Z"),
    };

    const results = await Promise.allSettled([
      billingFinancialObligationService.generateFinancialObligation(nonOverlappingPayload),
      billingFinancialObligationService.generateFinancialObligation(overlappingPayload),
    ]);

    const fulfilled = results.filter((entry) => entry.status === "fulfilled");
    const rejected = results.filter((entry) => entry.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);

    const loserPayload =
      results[0]?.status === "rejected" ? nonOverlappingPayload : overlappingPayload;
    const loserFailure = results[0]?.status === "rejected" ? results[0].reason : results[1]?.reason;
    assert.notEqual(loserFailure, undefined);

    const overlapCode = (error: unknown): string | null => {
      if (typeof error !== "object" || error === null || !("code" in error)) {
        return null;
      }
      const code = (error as { code: unknown }).code;
      return typeof code === "string" ? code : null;
    };

    const rejectedCode = overlapCode(loserFailure);
    if (
      isSqlTransientConcurrencyError(loserFailure) ||
      rejectedCode === "BILLING_FINANCIAL_OBLIGATION_LOCK_TIMEOUT"
    ) {
      await assert.rejects(
        () => billingFinancialObligationService.generateFinancialObligation(loserPayload),
        (error: unknown) =>
          overlapCode(error) === "BILLING_FINANCIAL_OBLIGATION_PERIOD_OVERLAP" ||
          overlapCode(error) === "BILLING_FINANCIAL_BILLING_PERIOD_WINDOW_MISMATCH",
      );
    } else {
      assert.ok(
        rejectedCode === "BILLING_FINANCIAL_OBLIGATION_PERIOD_OVERLAP" ||
          rejectedCode === "BILLING_FINANCIAL_BILLING_PERIOD_WINDOW_MISMATCH",
        `unexpected concurrent overlap rejection: ${rejectedCode}`,
      );
    }

    const count = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WHERE company_id = @companyId
      `);
    assert.equal(Number(count.recordset[0].c), 1);
  });

  it("coordinates enlisted obligation generation with contractual term registration", async () => {
    const companyId = await seedDisposableCompany(`Obl enlisted coord ${Date.now()}`);
    const sub = await paidSubscription({ companyId, agreedAmount: "175.000000" });
    const term = sub.terms[0];
    assert.ok(term);

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const successorFrom = new Date("2037-01-01T00:00:00.000Z");
      const registered = await billingSubscriptionService.registerContractualTerms({
        subscriptionId: sub.id,
        agreedAmount: "200.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 50,
        effectiveFrom: successorFrom,
        contractKind: "STANDARD_PAID",
        createdByUserId: ACTOR_USER_ID,
        enlistedTransaction: transaction,
      });

      const result = await billingFinancialObligationService.generateFinancialObligation({
        companyId,
        billingSubscriptionId: sub.id,
        billingSubscriptionTermId: registered.id,
        contractPeriodStart: successorFrom,
        contractPeriodEnd: new Date("2037-02-01T00:00:00.000Z"),
        dueAt: new Date("2037-01-08T00:00:00.000Z"),
        enlistedTransaction: transaction,
      });
      assert.equal(result.idempotentReplay, false);
      assert.equal(decimal18_6Equal(result.obligation.snapshotAgreedAmount, "200.000000"), true);
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    const count = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WHERE company_id = @companyId
      `);
    assert.equal(Number(count.recordset[0].c), 1);
  });
});