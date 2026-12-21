/**
 * DIN-642 Fase 4 — subscription link, obligations, reconciliation, cancellation requests.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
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
import { seedActiveBillingSubscription } from "../../test-helpers/billing-subscription-fixture";
import { billingCommercialPromotionService } from "./billing-commercial-promotion.service";
import { billingCommercialPromotionReconciliationService } from "./billing-commercial-promotion-reconciliation.service";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { billingFinancialObligationService } from "./billing-financial-obligation.service";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const seedBase = async (input: {
  companyId: string;
  actorUserId: string;
  billingPlanId: string;
  platformAdminId?: string;
  /** Reuse an existing billing_plans row (same billingPlanId across companies). */
  reuseBillingPlan?: boolean;
}) => {
  const pool = getPool();
  await pool.request().query(`
    IF COL_LENGTH(N'dbo.users', N'is_platform_admin') IS NULL
    BEGIN
      ALTER TABLE dbo.users ADD is_platform_admin BIT NOT NULL CONSTRAINT DF_users_is_platform_admin DEFAULT(0);
    END
  `);
  await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, input.companyId)
    .input("actorUserId", sql.UniqueIdentifier, input.actorUserId)
    .input("planId", sql.UniqueIdentifier, input.billingPlanId)
    .input("planCode", sql.NVarChar(40), `F4_${randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`)
    .query(`
      INSERT INTO dbo.users (id, name, email, password_hash, role, active)
      VALUES (
        @actorUserId,
        N'Owner',
        CONCAT(N'owner-', CONVERT(nvarchar(36), @actorUserId), N'@test.local'),
        N'x',
        N'ADMIN',
        1
      );
      INSERT INTO dbo.companies (id, name, default_timezone, status)
      VALUES (@companyId, N'F4 promo', N'America/Argentina/Buenos_Aires', N'ACTIVE');
      INSERT INTO dbo.user_company_memberships (user_id, company_id, role, status, is_default)
      VALUES (@actorUserId, @companyId, N'OWNER', N'ACTIVE', 1);
      ${
        input.reuseBillingPlan
          ? ""
          : `
      INSERT INTO dbo.billing_plans (id, plan_code, display_name, is_active)
      VALUES (@planId, @planCode, N'Plan F4', 1);
      `
      }
    `);
  if (input.platformAdminId) {
    await pool
      .request()
      .input("adminId", sql.UniqueIdentifier, input.platformAdminId)
      .query(`
        IF COL_LENGTH(N'dbo.users', N'is_platform_admin') IS NULL
        BEGIN
          ALTER TABLE dbo.users ADD is_platform_admin BIT NOT NULL CONSTRAINT DF_users_is_platform_admin DEFAULT(0);
        END
        INSERT INTO dbo.users (id, name, email, password_hash, role, active, is_platform_admin)
        VALUES (
          @adminId,
          N'Superadmin',
          CONCAT(N'super-', CONVERT(nvarchar(36), @adminId), N'@test.local'),
          N'x',
          N'ADMIN',
          1,
          1
        );
      `);
  }
};

describeEphemeral("DIN-642 fase 4 round-2 integration", () => {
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

  it("persists subscription link, rejects idempotent subscription conflict, blocks trial obligations, reconciles as superadmin", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 8);
    const companyId = randomUUID();
    const actorUserId = randomUUID();
    const platformAdminId = randomUUID();
    const billingPlanId = randomUUID();
    await seedBase({ companyId, actorUserId, billingPlanId, platformAdminId });
    const { subscriptionId, termId } = await seedActiveBillingSubscription({
      companyId,
      billingPlanId,
      effectiveFrom: "2027-01-01",
    });
    const otherCompanyId = randomUUID();
    const otherActorUserId = randomUUID();
    await seedBase({
      companyId: otherCompanyId,
      actorUserId: otherActorUserId,
      billingPlanId,
      reuseBillingPlan: true,
    });
    const otherSubscriptionId = (
      await seedActiveBillingSubscription({
        companyId: otherCompanyId,
        billingPlanId,
        effectiveFrom: "2027-01-01",
      })
    ).subscriptionId;

    const promotion = await billingCommercialPromotionService.createPromotion({
      promotionCode: `F4_${suffix}`,
      displayName: "F4 test",
      billingPlanId,
      referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
      referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
      termsVersion: "f4-v1",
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

    const created = await billingCommercialPromotionService.createAdhesion({
      companyId,
      promotionId: promotion.id,
      billingSubscriptionId: subscriptionId,
      effectiveStartOn: "2027-02-01",
      actorUserId,
      idempotencyKey: `f4-create-${suffix}`,
      referenceNow: new Date("2027-01-20T12:00:00.000Z"),
    });
    const adhesionId = created.record.adhesion.id;
    assert.equal(created.record.adhesion.billingSubscriptionId, subscriptionId.toLowerCase());

    const loaded = await billingCommercialPromotionAdhesionRepository.findById(companyId, adhesionId);
    assert.equal(loaded?.billingSubscriptionId, subscriptionId.toLowerCase());

    await assert.rejects(
      () =>
        billingCommercialPromotionService.createAdhesion({
          companyId,
          promotionId: promotion.id,
          billingSubscriptionId: otherSubscriptionId,
          effectiveStartOn: "2027-02-01",
          actorUserId,
          idempotencyKey: `f4-create-${suffix}`,
          referenceNow: new Date("2027-01-20T12:00:00.000Z"),
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
    );

    const pool = getPool();
    await assert.rejects(
      () =>
        pool
          .request()
          .input("companyId", sql.UniqueIdentifier, companyId)
          .input("adhesionId", sql.UniqueIdentifier, adhesionId)
          .input("otherSub", sql.UniqueIdentifier, otherSubscriptionId)
          .query(`
            UPDATE dbo.billing_commercial_promotion_adhesions
            SET billing_subscription_id = @otherSub, updated_at = SYSUTCDATETIME()
            WHERE company_id = @companyId AND id = @adhesionId
          `),
      () => true,
    );

    await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId,
      actorUserId: platformAdminId,
      asPlatformAdmin: true,
      referenceNow: new Date("2027-02-15T12:00:00.000Z"),
      dryRun: false,
    });

    const obligationDuringTrial = {
      companyId,
      billingSubscriptionId: subscriptionId,
      billingSubscriptionTermId: termId,
      contractPeriodStart: new Date("2027-02-01T03:00:00.000Z"),
      contractPeriodEnd: new Date("2027-03-01T03:00:00.000Z"),
      dueAt: new Date("2027-02-10T03:00:00.000Z"),
      createdByUserId: actorUserId,
    };
    await assert.rejects(
      () => billingFinancialObligationService.generateFinancialObligation(obligationDuringTrial),
      (error: unknown) =>
        (error as AppError).code === "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
    );
    await assert.rejects(
      () =>
        billingFinancialObligationService.generateFinancialObligation({
          ...obligationDuringTrial,
          contractPeriodStart: new Date("2027-03-01T03:00:00.000Z"),
          contractPeriodEnd: new Date("2027-04-01T03:00:00.000Z"),
          dueAt: new Date("2027-03-10T03:00:00.000Z"),
        }),
      (error: unknown) =>
        (error as AppError).code === "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
    );

    const companyResults = await billingCommercialPromotionReconciliationService.reconcileCompany({
      companyId,
      actorUserId: platformAdminId,
      asPlatformAdmin: true,
      referenceNow: new Date("2027-02-15T12:00:00.000Z"),
      dryRun: true,
    });
    assert.equal(companyResults.length, 1);
    assert.equal(companyResults[0]?.errors.length ?? 0, 0);

    const trialCancelKey = `f4-trial-cancel-${suffix}`;
    const cancelled = await billingCommercialPromotionService.requestClientCancellation({
      companyId,
      adhesionId,
      actorUserId,
      idempotencyKey: trialCancelKey,
      reason: "Prueba sin penalidad",
      referenceNow: new Date("2027-02-20T12:00:00.000Z"),
    });
    assert.equal(cancelled.outcome, "CANCELLED");
    const replayCancel = await billingCommercialPromotionService.requestClientCancellation({
      companyId,
      adhesionId,
      actorUserId,
      idempotencyKey: trialCancelKey,
      reason: "Prueba sin penalidad",
      referenceNow: new Date("2027-02-20T12:00:00.000Z"),
    });
    assert.equal(replayCancel.idempotentReplay, true);
  });
});