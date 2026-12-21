/**
 * DIN-642 Fase 3 — round-2 integration (ephemeral billing SQL only).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { isDatabaseIntegrationEnabled } from "../../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../../test-helpers/ephemeral-billing-exemption-database";
import { billingCommercialPromotionService } from "./billing-commercial-promotion.service";
import { billingCommercialPromotionReconciliationService } from "./billing-commercial-promotion-reconciliation.service";
import { billingCommercialPromotionFinancialService } from "./billing-commercial-promotion-financial.service";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";
import { seedActiveBillingSubscription } from "../../test-helpers/billing-subscription-fixture";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const seedPromotionFixtures = async (input: {
  companyId: string;
  actorUserId: string;
  billingPlanId: string;
}): Promise<void> => {
  const pool = getPool();
  await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, input.companyId)
    .input("actorUserId", sql.UniqueIdentifier, input.actorUserId)
    .input("planId", sql.UniqueIdentifier, input.billingPlanId)
    .input("planCode", sql.NVarChar(40), `AR27_${randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`)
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
      VALUES (@companyId, N'Promo test', N'America/Argentina/Buenos_Aires', N'ACTIVE');
      INSERT INTO dbo.user_company_memberships (user_id, company_id, role, status, is_default)
      VALUES (@actorUserId, @companyId, N'OWNER', N'ACTIVE', 1);
      INSERT INTO dbo.billing_plans (id, plan_code, display_name, is_active)
      VALUES (@planId, @planCode, N'Plan AR27', 1);
    `);
};

describeEphemeral("DIN-642 fase 3 round-2 integration", () => {
  let handle: EphemeralBillingExemptionHandle;
  let companyId = "";
  let actorUserId = "";
  let billingPlanId = "";
  let subscriptionId = "";

  before(async () => {
    handle = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(handle);
    companyId = randomUUID();
    actorUserId = randomUUID();
    billingPlanId = randomUUID();
    await seedPromotionFixtures({ companyId, actorUserId, billingPlanId });
    const seeded = await seedActiveBillingSubscription({
      companyId,
      billingPlanId,
      effectiveFrom: "2027-01-01",
    });
    subscriptionId = seeded.subscriptionId;
  });

  after(async () => {
    if (handle) {
      await destroyEphemeralBillingExemptionDatabase(handle);
    }
  });

  it("blocks bonified entry without acceptance and reconciles paid debt only after paid stage", async () => {
    const suffix = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
    const promotion = await billingCommercialPromotionService.createPromotion({
      promotionCode: `TEST_AR27_${suffix}`,
      displayName: "Test AR 27",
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
      idempotencyKey: `adh-${suffix}`,
      referenceNow: new Date("2027-01-20T12:00:00.000Z"),
    });
    const adhesionId = adhesion.record.adhesion.id;
    const conditionsDigest = adhesion.record.adhesion.conditionsDigest;

    const febDryRun = await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId,
      actorUserId,
      referenceNow: new Date("2027-02-15T12:00:00.000Z"),
      dryRun: true,
    });
    assert.equal(febDryRun.appliedTransitions[0]?.to, "TRIAL");

    const marchDryRun = await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId,
      actorUserId,
      referenceNow: new Date("2027-03-15T12:00:00.000Z"),
      dryRun: true,
    });
    assert.equal(marchDryRun.appliedTransitions[0]?.to, "TRIAL");
    assert.equal(marchDryRun.appliedTransitions[1]?.to, "AWAITING_ACCEPTANCE");

    await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId,
      actorUserId,
      referenceNow: new Date("2027-02-15T12:00:00.000Z"),
      dryRun: false,
    });

    await billingCommercialPromotionService.recordAcceptance({
      companyId,
      adhesionId,
      acceptedByUserId: actorUserId,
      idempotencyKey: `acc-${suffix}`,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsDigest,
      referenceNow: new Date("2027-03-01T12:00:00.000Z"),
    });

    await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId,
      actorUserId,
      referenceNow: new Date("2027-03-15T12:00:00.000Z"),
      dryRun: false,
    });

    await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId,
      actorUserId,
      referenceNow: new Date("2027-05-01T12:00:00.000Z"),
      dryRun: false,
    });

    const economics = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId,
      adhesionId,
      contractPeriodStartOn: "2027-05-01",
    });
    assert.equal(economics.billable, true);
    if (economics.billable) {
      assert.equal(economics.debtAuthorization.debtAuthorized, true);
    }
  });
});