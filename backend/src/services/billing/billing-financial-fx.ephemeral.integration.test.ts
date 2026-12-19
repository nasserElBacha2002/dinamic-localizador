/**
 * DIN-642 Fase 2 — FX settlement on financial obligations (ephemeral SQL).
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
import { billingCatalogService } from "./billing-catalog.service";
import { billingFinancialObligationService } from "./billing-financial-obligation.service";
import { billingFinancialTransferService } from "./billing-financial-transfer.service";
import { billingFxQuoteService } from "./billing-fx-quote.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { decimal18_6Equal } from "../../utils/billing/commercial-benefit-decimal";
import { fxRateEqual } from "../../utils/billing/billing-fx-decimal";
import { addUtcBillingPeriodEnd } from "../../utils/billing/billing-financial-obligation-period";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const ACTOR_USER_ID = "00000000-0000-4000-8000-000000000099";
/** Server-authoritative payment effective times must not be in the future. */
const pastEffectiveAt = (millisecondsAgo = 120_000): Date => new Date(Date.now() - millisecondsAgo);

const seedActorUser = async (): Promise<void> => {
  await getPool()
    .request()
    .input("userId", sql.UniqueIdentifier, ACTOR_USER_ID)
    .query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE id = @userId)
      BEGIN
        INSERT INTO dbo.users (id, name, email, password_hash, role, active)
        VALUES (@userId, N'FX Actor', N'fx-actor@test.local', N'x', N'ADMIN', 1);
      END
    `);
};

const seedCompany = async (name: string): Promise<string> => {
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

describeEphemeral("billing financial FX settlement ephemeral", () => {
  let handle: EphemeralBillingExemptionHandle;

  before(async () => {
    handle = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(handle);
    await seedActorUser();
  });

  after(async () => {
    if (handle) {
      await destroyEphemeralBillingExemptionDatabase(handle);
    }
  });

  it("emits converted obligation and rejects USD payment", async () => {
    const companyId = await seedCompany(`fx_obl_${randomUUID().slice(0, 8)}`);
    const plan = await billingCatalogService.createPlan({
      planCode: `FX_${Date.now().toString(36)}`,
      displayName: "FX plan",
      planKind: "CUSTOM",
    });
    const effectiveFrom = new Date("2031-05-01T00:00:00.000Z");
    const subscription = await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      effectiveFrom,
      initialTerms: {
        agreedAmount: "300.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 10,
        effectiveFrom,
        contractKind: "STANDARD_PAID",
        createdByUserId: ACTOR_USER_ID,
      },
    });

    const quoteAt = new Date("2031-05-01T12:00:00.000Z");
    await billingFxQuoteService.registerAdminQuote({
      fromCurrency: "USD",
      toCurrency: "ARS",
      rate: "1500",
      effectiveAt: quoteAt,
      createdByUserId: ACTOR_USER_ID,
    });

    const periodStart = effectiveFrom;
    const term = subscription.terms[0];
    assert.ok(term);
    const periodEnd = addUtcBillingPeriodEnd("MONTHLY", periodStart);
    const result = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: subscription.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: periodStart,
      contractPeriodEnd: periodEnd,
      dueAt: new Date("2031-05-10T00:00:00.000Z"),
      settlementCurrency: "ARS",
      fxQuoteReferenceAt: quoteAt,
      createdByUserId: ACTOR_USER_ID,
    });

    assert.equal(decimal18_6Equal(result.obligation.snapshotAgreedAmount, "300.000000"), true);
    assert.equal(result.obligation.snapshotCurrency, "USD");
    assert.equal(decimal18_6Equal(result.obligation.settlementAgreedAmount, "450000.000000"), true);
    assert.equal(result.obligation.settlementCurrency, "ARS");
    assert.ok(result.obligation.fxQuoteId);
    assert.equal(fxRateEqual(result.obligation.fxQuoteRate ?? "", "1500"), true);

    const replay = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: subscription.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: periodStart,
      contractPeriodEnd: periodEnd,
      dueAt: new Date("2031-05-10T00:00:00.000Z"),
      settlementCurrency: "ARS",
      fxQuoteReferenceAt: quoteAt,
      createdByUserId: ACTOR_USER_ID,
    });
    assert.equal(replay.idempotentReplay, true);

    await billingFxQuoteService.registerAdminQuote({
      fromCurrency: "USD",
      toCurrency: "ARS",
      rate: "2000",
      effectiveAt: quoteAt,
      createdByUserId: ACTOR_USER_ID,
    });

    const replayAfterNewQuote = await billingFinancialObligationService.generateFinancialObligation({
      companyId,
      billingSubscriptionId: subscription.id,
      billingSubscriptionTermId: term.id,
      contractPeriodStart: periodStart,
      contractPeriodEnd: periodEnd,
      dueAt: new Date("2031-05-10T00:00:00.000Z"),
      settlementCurrency: "ARS",
      fxQuoteReferenceAt: quoteAt,
      createdByUserId: ACTOR_USER_ID,
    });
    assert.equal(replayAfterNewQuote.idempotentReplay, true);
    assert.equal(replayAfterNewQuote.obligation.id, result.obligation.id);

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: subscription.id,
          billingSubscriptionTermId: term.id,
          contractPeriodStart: periodStart,
          contractPeriodEnd: periodEnd,
          dueAt: new Date("2031-05-10T00:00:00.000Z"),
          settlementCurrency: "USD",
          createdByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_OBLIGATION_INCOMPATIBLE_REPLAY",
    );
    assert.equal(replay.obligation.id, result.obligation.id);

    await assert.rejects(
      () =>
        billingFinancialTransferService.registerPayment({
          companyId,
          billingFinancialObligationId: result.obligation.id,
          amount: "1000.000000",
          currency: "USD",
          effectiveAt: pastEffectiveAt(300_000),
          bankTransferReference: "TX-USD-1",
          idempotencyKey: `pay-usd-${randomUUID()}`,
          recordedByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) => error instanceof AppError && error.code === "BILLING_FINANCIAL_CURRENCY_MISMATCH",
    );

    const payment = await billingFinancialTransferService.registerPayment({
      companyId,
      billingFinancialObligationId: result.obligation.id,
      amount: "450000.000000",
      currency: "ARS",
      effectiveAt: pastEffectiveAt(280_000),
      bankTransferReference: "TX-ARS-1",
      idempotencyKey: `pay-ars-${randomUUID()}`,
      recordedByUserId: ACTOR_USER_ID,
    });
    const balance = await billingFinancialTransferService.getObligationBalance({
      companyId,
      billingFinancialObligationId: result.obligation.id,
    });
    assert.equal(balance.status, "PAID");
  });

  it("fails without an authorized quote", async () => {
    const companyId = await seedCompany(`fx_none_${randomUUID().slice(0, 8)}`);
    const plan = await billingCatalogService.createPlan({
      planCode: `FXN_${Date.now().toString(36)}`,
      displayName: "FX none",
      planKind: "CUSTOM",
    });
    const effectiveFrom = new Date("2032-01-01T00:00:00.000Z");
    const subscription = await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      effectiveFrom,
      initialTerms: {
        agreedAmount: "100.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 5,
        effectiveFrom,
        contractKind: "STANDARD_PAID",
        createdByUserId: ACTOR_USER_ID,
      },
    });

    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          companyId,
          billingSubscriptionId: subscription.id,
          billingSubscriptionTermId: subscription.terms[0]!.id,
          contractPeriodStart: effectiveFrom,
          contractPeriodEnd: addUtcBillingPeriodEnd("MONTHLY", effectiveFrom),
          dueAt: new Date("2032-01-15T00:00:00.000Z"),
          settlementCurrency: "ARS",
          fxQuoteReferenceAt: effectiveFrom,
          createdByUserId: ACTOR_USER_ID,
        }),
      (error: unknown) => error instanceof AppError && error.code === "BILLING_FX_QUOTE_NOT_FOUND",
    );
  });
});