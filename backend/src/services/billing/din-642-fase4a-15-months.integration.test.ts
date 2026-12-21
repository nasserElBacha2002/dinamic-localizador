/**
 * DIN-642 Fase 4A — 15-month Argentina promotion billing integration.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { BILLING_LAUNCH_FIXED_MONTHLY_USD } from "../../constants/billing-launch-plan";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { isDatabaseIntegrationEnabled } from "../../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../../test-helpers/ephemeral-billing-exemption-database";
import { seedActiveBillingSubscription } from "../../test-helpers/billing-subscription-fixture";
import { addCalendarMonths } from "../../utils/billing/billing-commercial-promotion-calendar";
import { billingCommercialPromotionService } from "./billing-commercial-promotion.service";
import { billingCommercialPromotionReconciliationService } from "./billing-commercial-promotion-reconciliation.service";
import { billingFinancialObligationService } from "./billing-financial-obligation.service";
import {
  billingFinancialRecurringObligationRuntime,
  billingFinancialRecurringObligationService,
} from "./billing-financial-recurring-obligation.service";
import { billingFxQuoteService } from "./billing-fx-quote.service";
import { billingNegotiatedContractService } from "./billing-negotiated-contract.service";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";
import { contractPeriodCivilRange } from "../../utils/billing/billing-commercial-promotion-obligation-period";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const FX_RATE = "1500";
const ARS_SETTLEMENT_PER_MONTH = "450000.000000";

const baMonthStartUtc = (civilMonth: string): Date =>
  new Date(`${civilMonth}-01T03:00:00.000Z`);

const baMonthEndUtc = (civilMonth: string): Date =>
  new Date(`${addCalendarMonths(`${civilMonth}-01`, 1)}T03:00:00.000Z`);

const seedCompany = async (input: {
  companyId: string;
  actorUserId: string;
  billingPlanId: string;
  name?: string;
}) => {
  const pool = getPool();
  await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, input.companyId)
    .input("actorUserId", sql.UniqueIdentifier, input.actorUserId)
    .input("planId", sql.UniqueIdentifier, input.billingPlanId)
    .input("planCode", sql.NVarChar(40), `AR15_${randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`)
    .input("name", sql.NVarChar(200), input.name ?? "AR15")
    .query(`
      INSERT INTO dbo.users (id, name, email, password_hash, role, active)
      VALUES (@actorUserId, N'Owner', CONCAT(N'o-', CONVERT(nvarchar(36), @actorUserId), N'@t.local'), N'x', N'ADMIN', 1);
      INSERT INTO dbo.companies (id, name, default_timezone, status)
      VALUES (@companyId, @name, N'America/Argentina/Buenos_Aires', N'ACTIVE');
      INSERT INTO dbo.user_company_memberships (user_id, company_id, role, status, is_default)
      VALUES (@actorUserId, @companyId, N'OWNER', N'ACTIVE', 1);
      INSERT INTO dbo.billing_plans (id, plan_code, display_name, is_active)
      VALUES (@planId, @planCode, N'Plan AR15', 1);
    `);
};

type PromotionFixture = {
  companyId: string;
  actorUserId: string;
  billingPlanId: string;
  subscriptionId: string;
  termId: string;
  promotionId: string;
  adhesionId: string;
  conditionsDigest: string;
  suffix: string;
};

const bootstrapArgentinaPromotion = async (options?: {
  subscriptionEffectiveFrom?: string;
}): Promise<PromotionFixture> => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
  const companyId = randomUUID();
  const actorUserId = randomUUID();
  const billingPlanId = randomUUID();
  await seedCompany({ companyId, actorUserId, billingPlanId });
  const { subscriptionId, termId } = await seedActiveBillingSubscription({
    companyId,
    billingPlanId,
    effectiveFrom: options?.subscriptionEffectiveFrom ?? "2027-01-01",
  });

  const promotion = await billingCommercialPromotionService.createPromotion({
    promotionCode: `AR15_${suffix}`,
    displayName: "AR 15",
    billingPlanId,
    referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
    referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
    termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
    stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
    cancellationPolicy: { kind: "NONE" },
    actorUserId,
    referenceNow: new Date("2027-01-15T12:00:00.000Z"),
  });
  await billingCommercialPromotionService.publishPromotion({
    promotionId: promotion.id,
    actorUserId,
    referenceNow: new Date("2027-01-15T12:00:00.000Z"),
  });

  const adhesion = await billingCommercialPromotionService.createAdhesion({
    companyId,
    promotionId: promotion.id,
    billingSubscriptionId: subscriptionId,
    effectiveStartOn: "2027-02-01",
    actorUserId,
    idempotencyKey: `ar15-adh-${suffix}`,
    referenceNow: new Date("2027-01-20T12:00:00.000Z"),
  });

  return {
    companyId,
    actorUserId,
    billingPlanId,
    subscriptionId,
    termId,
    promotionId: promotion.id,
    adhesionId: adhesion.record.adhesion.id,
    conditionsDigest: adhesion.record.adhesion.conditionsDigest,
    suffix,
  };
};

const reconcileThrough = async (
  fixture: PromotionFixture,
  referenceNow: Date,
): Promise<void> => {
  await billingCommercialPromotionReconciliationService.reconcileAdhesion({
    companyId: fixture.companyId,
    adhesionId: fixture.adhesionId,
    actorUserId: fixture.actorUserId,
    referenceNow,
    dryRun: false,
  });
};

const PROMOTION_TIME_ZONE = "America/Argentina/Buenos_Aires";

const obligationCoversCivilMonth = (
  obligation: { contractPeriodStart: string | Date; contractPeriodEnd: string | Date },
  civilMonth: string,
): boolean => {
  const range = contractPeriodCivilRange({
    periodStart: new Date(obligation.contractPeriodStart),
    periodEnd: new Date(obligation.contractPeriodEnd),
    timeZone: PROMOTION_TIME_ZONE,
  });
  const monthStart = `${civilMonth}-01`;
  const monthEnd = addCalendarMonths(monthStart, 1);
  return range.startOn < monthEnd && monthStart <= range.endOn;
};

const paidCivilMonths = (): string[] => {
  const months: string[] = [];
  let cursor = "2027-05-01";
  for (let index = 0; index < 12; index += 1) {
    months.push(cursor.slice(0, 7));
    cursor = addCalendarMonths(cursor, 1);
  }
  return months;
};

describeEphemeral("DIN-642 fase 4A fifteen-month promotion integration", () => {
  let handle: EphemeralBillingExemptionHandle;

  before(async () => {
    handle = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(handle);
  });

  after(async () => {
    if (handle) {
      await destroyEphemeralBillingExemptionDatabase(handle);
    }
  });

  it("blocks trial/bonified months, authorizes 12 paid USD→ARS obligations, and replays idempotently", async () => {
    const fixture = await bootstrapArgentinaPromotion();

    for (const month of ["2027-02", "2027-03", "2027-04"]) {
      await assert.rejects(
        () =>
          billingFinancialObligationService.generateFinancialObligation({
            companyId: fixture.companyId,
            billingSubscriptionId: fixture.subscriptionId,
            billingSubscriptionTermId: fixture.termId,
            contractPeriodStart: baMonthStartUtc(month),
            contractPeriodEnd: baMonthEndUtc(month),
            dueAt: new Date(`${month}-10T03:00:00.000Z`),
            createdByUserId: fixture.actorUserId,
            referenceNow: baMonthStartUtc(month),
          }),
        (error: unknown) =>
          (error as AppError).code === "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
      );
    }

    await reconcileThrough(fixture, new Date("2027-05-01T12:00:00.000Z"));

    await billingCommercialPromotionService.recordAcceptance({
      companyId: fixture.companyId,
      adhesionId: fixture.adhesionId,
      acceptedByUserId: fixture.actorUserId,
      idempotencyKey: `acc-${fixture.suffix}`,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsDigest: fixture.conditionsDigest,
      referenceNow: new Date("2027-04-10T12:00:00.000Z"),
    });

    await reconcileThrough(fixture, new Date("2027-06-01T12:00:00.000Z"));

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId: fixture.companyId,
          billingSubscriptionId: fixture.subscriptionId,
          billingSubscriptionTermId: fixture.termId,
          contractPeriodStart: baMonthStartUtc("2027-05"),
          contractPeriodEnd: baMonthEndUtc("2027-05"),
          dueAt: new Date("2027-05-10T03:00:00.000Z"),
          createdByUserId: fixture.actorUserId,
          referenceNow: baMonthStartUtc("2027-05"),
          settlementCurrency: "USD",
        }),
      (error: unknown) => {
        const code = (error as AppError).code;
        return (
          code === "BILLING_FINANCIAL_PROMOTION_SETTLEMENT_MISMATCH" ||
          code === "BILLING_FINANCIAL_PROMOTION_SETTLEMENT_ARS_REQUIRED"
        );
      },
    );

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId: fixture.companyId,
          billingSubscriptionId: fixture.subscriptionId,
          billingSubscriptionTermId: fixture.termId,
          contractPeriodStart: baMonthStartUtc("2027-05"),
          contractPeriodEnd: baMonthEndUtc("2027-05"),
          dueAt: new Date("2027-05-10T03:00:00.000Z"),
          createdByUserId: fixture.actorUserId,
          referenceNow: baMonthStartUtc("2027-05"),
        }),
      (error: unknown) => (error as AppError).code === "BILLING_FX_QUOTE_NOT_FOUND",
    );

    await billingFxQuoteService.registerAdminQuote({
      fromCurrency: "USD",
      toCurrency: "ARS",
      rate: FX_RATE,
      effectiveAt: new Date("2027-05-01T12:00:00.000Z"),
      createdByUserId: fixture.actorUserId,
    });

    const months = paidCivilMonths();
    for (const month of months) {
      await billingFxQuoteService.registerAdminQuote({
        fromCurrency: "USD",
        toCurrency: "ARS",
        rate: FX_RATE,
        effectiveAt: baMonthStartUtc(month),
        createdByUserId: fixture.actorUserId,
      });
      const payload = {
        companyId: fixture.companyId,
        billingSubscriptionId: fixture.subscriptionId,
        billingSubscriptionTermId: fixture.termId,
        contractPeriodStart: baMonthStartUtc(month),
        contractPeriodEnd: baMonthEndUtc(month),
        dueAt: new Date(`${month}-10T03:00:00.000Z`),
        createdByUserId: fixture.actorUserId,
        referenceNow: baMonthStartUtc(month),
        fxQuoteReferenceAt: baMonthStartUtc(month),
      };
      const created = await billingFinancialObligationService.generateFinancialObligation(payload);
      assert.equal(created.idempotentReplay, false, month);
      const replay = await billingFinancialObligationService.generateFinancialObligation(payload);
      assert.equal(replay.idempotentReplay, true, month);
    }

    const { obligations } = await billingFinancialObligationService.listFinancialObligations({
      companyId: fixture.companyId,
      billingSubscriptionId: fixture.subscriptionId,
      limit: 50,
    });
    assert.equal(obligations.length, 12);
    for (const obligation of obligations) {
      assert.equal(obligation.snapshotCurrency, "USD");
      assert.ok(
        obligation.snapshotAgreedAmount === BILLING_LAUNCH_FIXED_MONTHLY_USD ||
          obligation.snapshotAgreedAmount === "300",
      );
      assert.equal(obligation.settlementCurrency, "ARS");
      assert.ok(
        obligation.settlementAgreedAmount === ARS_SETTLEMENT_PER_MONTH ||
          obligation.settlementAgreedAmount === "450000",
      );
      assert.ok(obligation.fxQuoteId);
      assert.ok(obligation.fxQuoteRate?.startsWith(FX_RATE));
    }
  });

  it("rejects paid-month generation without contractual acceptance", async () => {
    const fixture = await bootstrapArgentinaPromotion();
    await reconcileThrough(fixture, new Date("2027-05-01T12:00:00.000Z"));
    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId: fixture.companyId,
          billingSubscriptionId: fixture.subscriptionId,
          billingSubscriptionTermId: fixture.termId,
          contractPeriodStart: baMonthStartUtc("2027-05"),
          contractPeriodEnd: baMonthEndUtc("2027-05"),
          dueAt: new Date("2027-05-10T03:00:00.000Z"),
          createdByUserId: fixture.actorUserId,
          referenceNow: baMonthStartUtc("2027-05"),
        }),
      (error: unknown) => {
        const code = (error as AppError).code;
        return (
          code === "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED" ||
          code === "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE"
        );
      },
    );
  });

  it("regression: companies without promotion settle in contract currency", async () => {
    const companyId = randomUUID();
    const actorUserId = randomUUID();
    const billingPlanId = randomUUID();
    await seedCompany({ companyId, actorUserId, billingPlanId, name: "Plain" });
    const { subscriptionId, termId } = await seedActiveBillingSubscription({
      companyId,
      billingPlanId,
      effectiveFrom: "2027-01-01",
    });

    const created = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: subscriptionId,
      billingSubscriptionTermId: termId,
      contractPeriodStart: baMonthStartUtc("2027-06"),
      contractPeriodEnd: baMonthEndUtc("2027-06"),
      dueAt: new Date("2027-06-10T03:00:00.000Z"),
      createdByUserId: actorUserId,
      referenceNow: baMonthStartUtc("2027-06"),
    });
    assert.equal(created.obligation.snapshotCurrency, "USD");
    assert.equal(created.obligation.settlementCurrency, "USD");
    assert.equal(created.obligation.fxQuoteId, null);
  });

  it("allows the first civil month immediately after the exclusive calendar end (outside promotion guard)", async () => {
    const fixture = await bootstrapArgentinaPromotion();
    await billingCommercialPromotionService.recordAcceptance({
      companyId: fixture.companyId,
      adhesionId: fixture.adhesionId,
      acceptedByUserId: fixture.actorUserId,
      idempotencyKey: `acc-post-${fixture.suffix}`,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsDigest: fixture.conditionsDigest,
      referenceNow: new Date("2027-04-10T12:00:00.000Z"),
    });
    await reconcileThrough(fixture, new Date("2027-06-01T12:00:00.000Z"));

    const postPromo = await billingFinancialObligationService.generateFinancialObligation({
      companyId: fixture.companyId,
      billingSubscriptionId: fixture.subscriptionId,
      billingSubscriptionTermId: fixture.termId,
      contractPeriodStart: baMonthStartUtc("2028-05"),
      contractPeriodEnd: baMonthEndUtc("2028-05"),
      dueAt: new Date("2028-05-10T03:00:00.000Z"),
      createdByUserId: fixture.actorUserId,
      referenceNow: baMonthStartUtc("2028-05"),
    });
    assert.equal(postPromo.obligation.snapshotCurrency, "USD");
    assert.equal(postPromo.obligation.settlementCurrency, "USD");
    assert.equal(postPromo.obligation.fxQuoteId, null);
  });

  it("rejects price or currency changes during an active promotion commitment", async () => {
    const fixture = await bootstrapArgentinaPromotion();
    await assert.rejects(
      () =>
        billingNegotiatedContractService.modifyContractualTerms({
          subscriptionId: fixture.subscriptionId,
          companyId: fixture.companyId,
          agreedAmount: "300.000000",
          currency: "ARS",
          billingPeriod: "MONTHLY",
          seatMin: 1,
          seatMax: 100,
          effectiveFrom: new Date("2027-08-01T00:00:00.000Z"),
          actorUserId: fixture.actorUserId,
          adminRequestKey: `price-${fixture.suffix}`,
        }),
      (error: unknown) =>
        (error as AppError).code === "BILLING_PROMOTION_COMMITMENT_TERMS_LOCKED",
    );
  });

  it("rejects incompatible contractual modifications while a promotion adhesion is open", async () => {
    const fixture = await bootstrapArgentinaPromotion();
    await assert.rejects(
      () =>
        billingNegotiatedContractService.modifyContractualTerms({
          subscriptionId: fixture.subscriptionId,
          companyId: fixture.companyId,
          agreedAmount: "300.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          seatMin: 1,
          seatMax: 100,
          effectiveFrom: new Date("2027-12-01T00:00:00.000Z"),
          effectiveTo: new Date("2027-12-15T00:00:00.000Z"),
          actorUserId: fixture.actorUserId,
          adminRequestKey: `gap-${fixture.suffix}`,
        }),
      (error: unknown) => {
        const code = (error as AppError).code;
        return (
          code === "BILLING_PROMOTION_CONTRACT_TERMS_INCOMPATIBLE" ||
          code === "BILLING_PROMOTION_PLAN_MISMATCH"
        );
      },
    );
  });

  it("serializes concurrent obligation generation for the same paid period", async () => {
    const fixture = await bootstrapArgentinaPromotion();
    await billingCommercialPromotionService.recordAcceptance({
      companyId: fixture.companyId,
      adhesionId: fixture.adhesionId,
      acceptedByUserId: fixture.actorUserId,
      idempotencyKey: `acc-conc-${fixture.suffix}`,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsDigest: fixture.conditionsDigest,
      referenceNow: new Date("2027-04-10T12:00:00.000Z"),
    });
    await reconcileThrough(fixture, new Date("2027-06-01T12:00:00.000Z"));

    await billingFxQuoteService.registerAdminQuote({
      fromCurrency: "USD",
      toCurrency: "ARS",
      rate: FX_RATE,
      effectiveAt: new Date("2027-05-01T12:00:00.000Z"),
      createdByUserId: fixture.actorUserId,
    });

    const payload = {
      companyId: fixture.companyId,
      billingSubscriptionId: fixture.subscriptionId,
      billingSubscriptionTermId: fixture.termId,
      contractPeriodStart: baMonthStartUtc("2027-05"),
      contractPeriodEnd: baMonthEndUtc("2027-05"),
      dueAt: new Date("2027-05-10T03:00:00.000Z"),
      createdByUserId: fixture.actorUserId,
      referenceNow: baMonthStartUtc("2027-05"),
      fxQuoteReferenceAt: new Date("2027-05-01T12:00:00.000Z"),
    };

    const [first, second] = await Promise.all([
      billingFinancialObligationService.generateFinancialObligation(payload),
      billingFinancialObligationService.generateFinancialObligation(payload),
    ]);
    const replays = [first.idempotentReplay, second.idempotentReplay].filter(Boolean).length;
    assert.ok(replays >= 1);
    const { obligations } = await billingFinancialObligationService.listFinancialObligations({
      companyId: fixture.companyId,
      billingSubscriptionId: fixture.subscriptionId,
      limit: 10,
    });
    assert.equal(obligations.length, 1);
  });

  it("recurring worker generates promotional obligation in ARS for the due period", async () => {
    const fixture = await bootstrapArgentinaPromotion();
    await billingCommercialPromotionService.recordAcceptance({
      companyId: fixture.companyId,
      adhesionId: fixture.adhesionId,
      acceptedByUserId: fixture.actorUserId,
      idempotencyKey: `acc-rec-${fixture.suffix}`,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsDigest: fixture.conditionsDigest,
      referenceNow: new Date("2027-04-10T12:00:00.000Z"),
    });
    await reconcileThrough(fixture, new Date("2027-06-01T12:00:00.000Z"));
    for (const month of paidCivilMonths().slice(0, 3)) {
      await billingFxQuoteService.registerAdminQuote({
        fromCurrency: "USD",
        toCurrency: "ARS",
        rate: FX_RATE,
        effectiveAt: baMonthStartUtc(month),
        createdByUserId: fixture.actorUserId,
      });
    }

    const before = await billingFinancialObligationService.listFinancialObligations({
      companyId: fixture.companyId,
      billingSubscriptionId: fixture.subscriptionId,
      limit: 20,
    });
    assert.equal(
      before.obligations.filter((obligation) => obligationCoversCivilMonth(obligation, "2027-05"))
        .length,
      0,
    );

    const subscription = await billingSubscriptionRepository.findById(fixture.subscriptionId);
    assert.ok(subscription);

    const originalList = billingSubscriptionRepository.listActiveSubscriptionsForRecurringBatch;
    billingSubscriptionRepository.listActiveSubscriptionsForRecurringBatch = async (input) => {
      if (input.afterSubscriptionId) {
        return [];
      }
      return [subscription];
    };

    const originalMaxPeriods = billingFinancialRecurringObligationRuntime.maxPeriodsPerRun;
    billingFinancialRecurringObligationRuntime.maxPeriodsPerRun = () => 12;
    const referenceNow = new Date("2027-06-15T12:00:00.000Z");
    const firstPaidMonths = paidCivilMonths().slice(0, 3);
    try {
      const counts = await billingFinancialRecurringObligationService.processDueRenewals(
        referenceNow,
      );
      assert.equal(counts.dryRun, 0);
      assert.ok(
        counts.generated >= 1,
        `expected at least one generated obligation; skips=${counts.skipped}`,
      );
    } finally {
      billingFinancialRecurringObligationRuntime.maxPeriodsPerRun = originalMaxPeriods;
      billingSubscriptionRepository.listActiveSubscriptionsForRecurringBatch = originalList;
    }

    const afterWorker = await billingFinancialObligationService.listFinancialObligations({
      companyId: fixture.companyId,
      billingSubscriptionId: fixture.subscriptionId,
      limit: 20,
    });
    const mayObligations = afterWorker.obligations.filter((obligation) =>
      obligationCoversCivilMonth(obligation, "2027-05"),
    );
    assert.equal(
      mayObligations.length,
      1,
      `expected exactly one May 2027 obligation; found ${mayObligations.length}: ${JSON.stringify(afterWorker.obligations)}`,
    );
    const mayObligation = mayObligations[0];

    for (const month of firstPaidMonths) {
      const covering = afterWorker.obligations.filter((obligation) =>
        obligationCoversCivilMonth(obligation, month),
      );
      if (month === "2027-05") {
        assert.equal(covering.length, 1);
      } else {
        assert.equal(
          covering.length,
          0,
          `expected no obligation yet for ${month} on first worker run`,
        );
      }
    }
    assert.equal(mayObligation.companyId, fixture.companyId);
    assert.equal(mayObligation.settlementCurrency, "ARS");
    assert.equal(mayObligation.snapshotCurrency, "USD");
    assert.ok(
      mayObligation.settlementAgreedAmount === ARS_SETTLEMENT_PER_MONTH ||
        mayObligation.settlementAgreedAmount === "450000",
    );
    assert.ok(
      mayObligation.snapshotAgreedAmount === BILLING_LAUNCH_FIXED_MONTHLY_USD ||
        mayObligation.snapshotAgreedAmount === "300",
    );
    assert.ok(mayObligation.fxQuoteId);
    assert.ok(mayObligation.fxQuoteRate?.startsWith(FX_RATE));
  });
});