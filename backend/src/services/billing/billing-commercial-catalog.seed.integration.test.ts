import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BILLING_CUSTOM_PUBLIC_PLAN_CODE } from "../../constants/billing-public-offer";
import { BILLING_TRIAL_PLAN_CODE, defaultTrialSeatMax } from "../../constants/billing-trial";
import { getPool } from "../../database/connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { publicCommercialCatalogService } from "./public-commercial-catalog.service";
import {
  applyCommercialCatalogSeed,
  type CommercialCatalogSeedRequest,
} from "./billing-commercial-catalog.seed";
import { CommercialCatalogSeedError } from "./billing-commercial-catalog-seed-plan";

const request = (overrides: Partial<CommercialCatalogSeedRequest> = {}): CommercialCatalogSeedRequest => ({
  mode: "local",
  dryRun: false,
  purgeUnreferenced: false,
  allowEphemeralDatabase: true,
  ...overrides,
});

describeDatabaseIntegration("DIN-584 commercial catalog seed and reminder ledger", () => {
  before(async () => {
    await setupDatabaseIntegration();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("migration 185/186 stores reminder reservations without treating them as sent", async () => {
    const columns = await getPool().request().query(`
      SELECT COL_LENGTH(N'dbo.billing_trial_reminder_deliveries', N'delivery_status') AS status_length,
             COL_LENGTH(N'dbo.billing_trial_reminder_deliveries', N'deduplication_key') AS key_length
    `);
    assert.ok(Number(columns.recordset[0]?.status_length) > 0);
    assert.ok(Number(columns.recordset[0]?.key_length) > 0);
  });

  it("publishes only the trial and custom offers and stays idempotent", async () => {
    const first = await applyCommercialCatalogSeed(request());
    const second = await applyCommercialCatalogSeed(request());
    const catalog = await publicCommercialCatalogService.getPublicCatalog();
    assert.equal(catalog.plans.length, 2);
    assert.deepEqual(
      catalog.plans.map((plan) => plan.planCode),
      [BILLING_TRIAL_PLAN_CODE, BILLING_CUSTOM_PUBLIC_PLAN_CODE],
    );
    assert.equal(catalog.plans[0]?.trialLimits?.seatMax, defaultTrialSeatMax());
    assert.equal(catalog.plans[0]?.trialLimits?.requiresPaymentMethod, false);
    assert.equal(catalog.plans[1]?.tiers.length, 0);
    const trialCount = await getPool()
      .request()
      .input("code", BILLING_TRIAL_PLAN_CODE)
      .query(`SELECT COUNT(*) AS total FROM dbo.billing_plans WHERE plan_code = @code`);
    const customCount = await getPool()
      .request()
      .input("code", BILLING_CUSTOM_PUBLIC_PLAN_CODE)
      .query(`SELECT COUNT(*) AS total FROM dbo.billing_plans WHERE plan_code = @code`);
    assert.equal(Number(trialCount.recordset[0]?.total), 1);
    assert.equal(Number(customCount.recordset[0]?.total), 1);
    assert.equal(first.plans.filter((plan) => plan.planCode === BILLING_CUSTOM_PUBLIC_PLAN_CODE).length, 1);
    assert.equal(second.plans.filter((plan) => plan.planCode === BILLING_CUSTOM_PUBLIC_PLAN_CODE).length, 1);
  });

  it("does not delete a referenced plan and rejects production purge", async () => {
    const launch = await billingPlanRepository.findByCode("LANZAMIENTO");
    assert.ok(launch, "launch plan remains after the trial seed");
    await applyCommercialCatalogSeed(request({ purgeUnreferenced: true }));
    const stillThere = await billingPlanRepository.findByCode("LANZAMIENTO");
    assert.ok(stillThere);
    await assert.rejects(
      () => applyCommercialCatalogSeed(request({ mode: "production", purgeUnreferenced: true })),
      (error: unknown) => error instanceof CommercialCatalogSeedError,
    );
  });
});
