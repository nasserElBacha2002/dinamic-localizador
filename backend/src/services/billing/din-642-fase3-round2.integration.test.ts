/**
 * DIN-642 Fase 3 — round-2 integration (ephemeral SQL only).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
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
import { resolveIntegrationPlatformAdminEmail } from "../../test-helpers/integration-platform-admin";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

describeEphemeral("DIN-642 fase 3 round-2 integration", () => {
  let handle: EphemeralBillingExemptionHandle;
  let companyId = "";
  let actorUserId = "";
  let billingPlanId = "";

  before(async () => {
    handle = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(handle);
    const pool = getPool();
    const adminEmail = resolveIntegrationPlatformAdminEmail();
    const admin = await pool.request().input("email", adminEmail).query(`
      SELECT TOP 1 u.id AS user_id, c.id AS company_id
      FROM dbo.users u
      INNER JOIN dbo.user_company_memberships m ON m.user_id = u.id AND m.status = N'ACTIVE'
      INNER JOIN dbo.companies c ON c.id = m.company_id AND c.status = N'ACTIVE'
      WHERE u.email = @email AND u.active = 1
    `);
    actorUserId = String(admin.recordset[0]?.user_id).toLowerCase();
    companyId = String(admin.recordset[0]?.company_id).toLowerCase();
    const plan = await pool.request().query(`
      SELECT TOP 1 id FROM dbo.billing_plans WHERE is_active = 1 ORDER BY plan_code
    `);
    billingPlanId = String(plan.recordset[0]?.id).toLowerCase();
  });

  after(async () => {
    if (handle) {
      await destroyEphemeralBillingExemptionDatabase(handle);
    }
  });

  it("blocks TRIAL to bonified without acceptance and reconciles from PENDING after acceptance", async () => {
    const promotion = await billingCommercialPromotionService.createPromotion({
      promotionCode: `TEST_AR27_${Date.now()}`,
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
      effectiveStartOn: "2027-02-01",
      actorUserId,
      idempotencyKey: `adh-${promotion.id.slice(0, 8)}`,
      referenceNow: new Date("2027-01-20T12:00:00.000Z"),
    });
    const dryCatchUp = await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId: adhesion.record.adhesion.id,
      actorUserId,
      referenceNow: new Date("2027-02-15T12:00:00.000Z"),
      dryRun: true,
    });
    assert.equal(dryCatchUp.finalStatus, "TRIAL");

    const blockedCatchUp = await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId: adhesion.record.adhesion.id,
      actorUserId,
      referenceNow: new Date("2027-03-15T12:00:00.000Z"),
      dryRun: true,
    });
    assert.equal(blockedCatchUp.appliedTransitions[0]?.to, "AWAITING_ACCEPTANCE");

    await billingCommercialPromotionService.recordAcceptance({
      companyId,
      adhesionId: adhesion.record.adhesion.id,
      acceptedByUserId: actorUserId,
      idempotencyKey: `acc-${promotion.id.slice(0, 8)}`,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      referenceNow: new Date("2027-03-01T12:00:00.000Z"),
    });

    const afterAcceptance = await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId,
      adhesionId: adhesion.record.adhesion.id,
      actorUserId,
      referenceNow: new Date("2027-03-15T12:00:00.000Z"),
      dryRun: false,
    });
    assert.ok(afterAcceptance.appliedTransitions.some((row) => row.to === "BONIFIED"));

    const economics = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId,
      adhesionId: adhesion.record.adhesion.id,
      contractPeriodStartOn: "2027-05-01",
    });
    assert.equal(economics.billable, true);
    if (economics.billable) {
      assert.equal(economics.debtAuthorization.debtAuthorized, true);
    }
  });
});