/**
 * DIN-464 Fase 2A — catalog admin HTTP surface backed by commercial admin + catalog services.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import express from "express";
import sql from "mssql";
import { applySqlScriptInTransaction } from "../database/run-migrations";
import { getPool } from "../database/connection";
import { authenticate } from "../middleware/authenticate";
import { errorHandler } from "../middleware/error-handler";
import { billingCommercialRouter } from "./billing-commercial.routes";
import { billingPlanPriceRepository } from "../repositories/billing/billing-plan-price.repository";
import { billingPlanRepository } from "../repositories/billing/billing-plan.repository";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { BILLING_CATALOG_AUDIT_ACTIONS } from "../constants/billing-catalog-admin";
import { isDatabaseIntegrationEnabled } from "../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../test-helpers/ephemeral-billing-exemption-database";
import { normalizeDecimalString } from "../utils/money-decimal";
import { billingCommercialAdminService } from "../services/billing/billing-commercial-admin.service";
import { seedBillingLaunchPlan } from "../services/billing/billing-launch-plan.seed";
import { billingNegotiatedContractService } from "../services/billing/billing-negotiated-contract.service";
import { billingSubscriptionService } from "../services/billing/billing-subscription.service";
import { AppError } from "../errors/app-error";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const ACTOR_USER_ID = "00000000-0000-0000-0000-000000000199";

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

describeEphemeral("billing commercial catalog admin ephemeral SQL proofs", () => {
  let ephemeral: EphemeralBillingExemptionHandle;
  let launchPlanId: string;
  let launchTierId: string;

  before(async () => {
    ephemeral = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(ephemeral);

    await getPool().request().query(`
      IF COL_LENGTH(N'dbo.users', N'is_platform_admin') IS NULL
      BEGIN
        ALTER TABLE dbo.users
          ADD is_platform_admin BIT NOT NULL
            CONSTRAINT DF_users_ephemeral_platform_admin DEFAULT 0;
      END
    `);
    await getPool()
      .request()
      .input("userId", sql.UniqueIdentifier, ACTOR_USER_ID)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE id = @userId)
        BEGIN
          INSERT INTO dbo.users (id, name, email, password_hash, role, active, is_platform_admin)
          VALUES (
            @userId,
            N'Catalog Admin',
            N'catalog-admin-464@test.local',
            N'x',
            N'ADMIN',
            1,
            1
          );
        END
        ELSE
        BEGIN
          UPDATE dbo.users
          SET active = 1, is_platform_admin = 1
          WHERE id = @userId;
        END
      `);

    const seeded = await seedBillingLaunchPlan();
    launchPlanId = seeded.planId;
    launchTierId = seeded.tierId;
  });

  after(async () => {
    if (ephemeral) {
      await destroyEphemeralBillingExemptionDatabase(ephemeral);
    }
  });

  it("lists catalog with versioned prices without mutating subscription terms", async () => {
    const companyId = await seedDisposableCompany(`Catalog HTTP isolation ${randomUUID()}`);
    const effectiveFrom = new Date("2026-10-01T00:00:00.000Z");
    const created = await billingNegotiatedContractService.createNegotiatedAgreement({
      companyId,
      billingPlanId: launchPlanId,
      billingPlanTierId: launchTierId,
      effectiveFrom,
      agreedAmount: "300.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      seatMin: 1,
      seatMax: 100,
      actorUserId: ACTOR_USER_ID,
    });

    const priceAdminKey = `catalog-price-${randomUUID()}`;
    const publishedPrice = await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: launchTierId,
      amount: "350.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      effectiveFrom: new Date("2027-02-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: priceAdminKey,
    });

    const terms = await billingSubscriptionService.getCurrentTerms(
      created.id,
      new Date("2027-06-01T00:00:00.000Z"),
    );
    assert.equal(normalizeDecimalString(terms?.agreedAmount ?? ""), "300");

    const history = await billingCommercialAdminService.listTierPriceHistory(launchTierId);
    assert.ok(history.length >= 2);
    const closed = history.find((row) => row.effectiveTo != null);
    const open = history.find((row) => row.effectiveTo == null);
    assert.ok(closed);
    assert.ok(open);
    assert.equal(normalizeDecimalString(open?.amount ?? ""), "350");

    const catalogAtMid2027 = await billingCommercialAdminService.listCommercialCatalog({
      at: new Date("2027-06-01T00:00:00.000Z"),
    });
    const launch = catalogAtMid2027.find((entry) => entry.id === launchPlanId);
    assert.ok(launch);
    const tier = launch?.tiers.find((row) => row.id === launchTierId);
    assert.ok(tier);
    const activePrice = tier?.prices.find((price) => price.priceKind === "REGULAR");
    assert.ok(activePrice);
    assert.equal(normalizeDecimalString(activePrice?.amount ?? ""), "350");

    const catalogBeforePrice = await billingCommercialAdminService.listCommercialCatalog({
      at: new Date("2027-01-15T00:00:00.000Z"),
    });
    const launchBefore = catalogBeforePrice.find((entry) => entry.id === launchPlanId);
    const tierBefore = launchBefore?.tiers.find((row) => row.id === launchTierId);
    const priorRegular = tierBefore?.prices.find((price) => price.priceKind === "REGULAR");
    assert.ok(priorRegular);
    assert.notEqual(normalizeDecimalString(priorRegular.amount), "350");

    const auditRows = await getPool()
      .request()
      .input("userId", sql.UniqueIdentifier, ACTOR_USER_ID)
      .input("entityId", sql.UniqueIdentifier, publishedPrice.id)
      .query(`
        SELECT action, user_id, entity_id, previous_data, new_data
        FROM dbo.platform_audit_logs
        WHERE user_id = @userId
          AND entity_type = N'billing_plan_price'
          AND entity_id = @entityId
          AND action = N'${BILLING_CATALOG_AUDIT_ACTIONS.PRICE_PUBLISHED}'
      `);
    assert.equal(auditRows.recordset.length, 1);
    assert.equal(String(auditRows.recordset[0].user_id).toUpperCase(), ACTOR_USER_ID.toUpperCase());
    const parsedPrevious = JSON.parse(String(auditRows.recordset[0].previous_data));
    assert.ok(parsedPrevious.supersededOpenPrice);
    assert.equal(parsedPrevious.closedEffectiveTo, "2027-02-01T00:00:00.000Z");
    const parsedNew = JSON.parse(String(auditRows.recordset[0].new_data));
    assert.equal(normalizeDecimalString(String(parsedNew.amount)), "350");
  });

  it("persists marketing fields on plan create and preserves them on partial PATCH", async () => {
    const suffix = randomUUID().slice(0, 8);
    const created = await billingCommercialAdminService.createPlan({
      planCode: `MKT_${suffix}`,
      displayName: "Marketing plan",
      marketingBadge: "Popular",
      marketingDrive: "Best for growing teams",
      marketingDescription: "Full marketing description",
      marketingFeatures: ["Feature one", "Feature two"],
      planKind: "CUSTOM",
      sortOrder: 3,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `mkt-create-${suffix}`,
    });
    assert.equal(created.marketingBadge, "Popular");
    assert.equal(created.marketingDrive, "Best for growing teams");
    assert.equal(created.marketingDescription, "Full marketing description");
    assert.deepEqual(created.marketingFeatures, ["Feature one", "Feature two"]);

    const fromDb = await billingPlanRepository.findById(created.id);
    assert.ok(fromDb);
    assert.equal(fromDb.marketingBadge, "Popular");
    assert.equal(fromDb.marketingDrive, "Best for growing teams");
    assert.equal(fromDb.marketingDescription, "Full marketing description");
    assert.deepEqual(fromDb.marketingFeatures, ["Feature one", "Feature two"]);

    const catalog = await billingCommercialAdminService.listCommercialCatalog({ activeOnly: true });
    const listed = catalog.find((entry) => entry.id === created.id);
    assert.ok(listed);
    assert.equal(listed.marketingBadge, "Popular");
    assert.deepEqual(listed.marketingFeatures, ["Feature one", "Feature two"]);

    const patched = await billingCommercialAdminService.updatePlanMetadata(created.id, {
      sortOrder: 9,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `mkt-patch-${suffix}`,
    });
    assert.equal(patched.sortOrder, 9);
    assert.equal(patched.marketingBadge, "Popular");
    assert.equal(patched.marketingDrive, "Best for growing teams");
    assert.equal(patched.marketingDescription, "Full marketing description");
    assert.deepEqual(patched.marketingFeatures, ["Feature one", "Feature two"]);

    const auditRows = await getPool()
      .request()
      .input("entityId", sql.UniqueIdentifier, created.id)
      .input("userId", sql.UniqueIdentifier, ACTOR_USER_ID)
      .query(`
        SELECT action, new_data
        FROM dbo.platform_audit_logs
        WHERE user_id = @userId
          AND entity_type = N'billing_plan'
          AND entity_id = @entityId
          AND action = N'${BILLING_CATALOG_AUDIT_ACTIONS.PLAN_CREATED}'
      `);
    assert.equal(auditRows.recordset.length, 1);
    const parsedNew = JSON.parse(String(auditRows.recordset[0].new_data));
    assert.equal(parsedNew.marketingBadge, "Popular");
    assert.deepEqual(parsedNew.marketingFeatures, ["Feature one", "Feature two"]);
  });

  it("creates plan and tier visible in catalog listing", async () => {
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `HTTP_CAT_${suffix}`,
      displayName: "HTTP Catalog Plan",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `plan-${suffix}`,
    });
    const tier = await billingCommercialAdminService.createTier(plan.id, {
      tierCode: `TIER_${suffix}`,
      displayName: "Tier A",
      seatMin: 1,
      seatMax: 25,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `tier-${suffix}`,
    });

    await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tier.id,
      amount: "99.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      effectiveFrom: new Date("2027-03-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `price-${suffix}`,
    });

    const catalogBefore = await billingCommercialAdminService.listCommercialCatalog({
      at: new Date("2027-02-15T00:00:00.000Z"),
      activeOnly: true,
    });
    const beforeEntry = catalogBefore.find((entry) => entry.id === plan.id);
    assert.ok(beforeEntry);
    const beforeTier = beforeEntry.tiers.find((row) => row.id === tier.id);
    assert.ok(beforeTier);
    assert.equal(beforeTier.prices.filter((price) => price.priceKind === "REGULAR").length, 0);

    const catalogAfter = await billingCommercialAdminService.listCommercialCatalog({
      at: new Date("2027-04-01T00:00:00.000Z"),
      activeOnly: true,
    });
    const found = catalogAfter.find((entry) => entry.id === plan.id);
    assert.ok(found);
    assert.equal(found.tiers.length, 1);
    assert.equal(found.tiers[0].id, tier.id);
    assert.equal(found.tiers[0].prices.length, 1);
    assert.equal(normalizeDecimalString(found.tiers[0].prices[0].amount), "99");
  });

  it("replays catalog adminRequestKey without duplicate ledger or audit", async () => {
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `IDEM_${suffix}`,
      displayName: "Idempotent plan",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `idem-plan-${suffix}`,
    });
    const adminRequestKey = `idem-update-${suffix}`;
    const first = await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      displayName: "Renamed once",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey,
    });
    const second = await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      displayName: "Renamed once",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey,
    });
    assert.equal(first.id, second.id);
    assert.equal(first.displayName, "Renamed once");
    assert.equal(second.displayName, "Renamed once");

    const altered = await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      displayName: "Changed live",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `idem-update-live-${suffix}`,
    });
    assert.equal(altered.displayName, "Changed live");

    const replayed = await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      displayName: "Renamed once",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey,
    });
    assert.equal(replayed.displayName, "Renamed once");

    const ledger = await getPool()
      .request()
      .input("key", sql.NVarChar(128), adminRequestKey)
      .query(`
        SELECT COUNT(*) AS c
        FROM dbo.billing_catalog_admin_requests
        WHERE admin_request_key = @key
      `);
    assert.equal(Number(ledger.recordset[0]?.c ?? 0), 1);

    const audits = await getPool()
      .request()
      .input("entityId", sql.UniqueIdentifier, plan.id)
      .query(`
        SELECT COUNT(*) AS c
        FROM dbo.platform_audit_logs
        WHERE entity_type = N'billing_plan'
          AND entity_id = @entityId
          AND action = N'${BILLING_CATALOG_AUDIT_ACTIONS.PLAN_UPDATED}'
      `);
    assert.equal(Number(audits.recordset[0]?.c ?? 0), 2);
  });

  it("rejects adminRequestKey reuse with a different catalog payload", async () => {
    const suffix = randomUUID().slice(0, 8);
    const adminRequestKey = `mismatch-${suffix}`;
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `MIS_${suffix}`,
      displayName: "Mismatch plan",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `mismatch-plan-${suffix}`,
    });

    await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      displayName: "First name",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey,
    });

    await assert.rejects(
      () =>
        billingCommercialAdminService.updatePlanMetadata(plan.id, {
          displayName: "Other name",
          actorUserId: ACTOR_USER_ID,
          adminRequestKey,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "BILLING_ADMIN_REQUEST_PAYLOAD_MISMATCH");
        return true;
      },
    );
  });

  it("handles concurrent catalog retries with the same adminRequestKey", async () => {
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `CONC_${suffix}`,
      displayName: "Concurrent plan",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `conc-plan-${suffix}`,
    });
    const adminRequestKey = `conc-${suffix}`;
    const patch = {
      displayName: "Concurrent target",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey,
    };

    const results = await Promise.allSettled([
      billingCommercialAdminService.updatePlanMetadata(plan.id, patch),
      billingCommercialAdminService.updatePlanMetadata(plan.id, patch),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled") as Array<
      PromiseFulfilledResult<Awaited<ReturnType<typeof billingCommercialAdminService.updatePlanMetadata>>>
    >;
    assert.equal(fulfilled.length, 2);
    assert.equal(fulfilled[0].value.id, fulfilled[1].value.id);
    assert.equal(fulfilled[0].value.displayName, "Concurrent target");

    const ledger = await getPool()
      .request()
      .input("key", sql.NVarChar(128), adminRequestKey)
      .query(`
        SELECT COUNT(*) AS c FROM dbo.billing_catalog_admin_requests WHERE admin_request_key = @key
      `);
    assert.equal(Number(ledger.recordset[0]?.c ?? 0), 1);
  });

  it("persists audit rows for all five catalog admin mutations", async () => {
    const suffix = randomUUID().slice(0, 8);
    const planKey = `audit-plan-${suffix}`;
    const tierKey = `audit-tier-${suffix}`;
    const planPatchKey = `audit-plan-patch-${suffix}`;
    const tierPatchKey = `audit-tier-patch-${suffix}`;
    const priceKey = `audit-price-${suffix}`;

    const plan = await billingCommercialAdminService.createPlan({
      planCode: `AUD_${suffix}`,
      displayName: "Audit trail",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: planKey,
    });
    const tier = await billingCommercialAdminService.createTier(plan.id, {
      tierCode: `AUDT_${suffix}`,
      displayName: "Audit tier",
      seatMin: 1,
      seatMax: 10,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: tierKey,
    });
    await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      description: "With description",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: planPatchKey,
    });
    await billingCommercialAdminService.updateTierMetadata(tier.id, {
      seatMax: 15,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: tierPatchKey,
    });
    const price = await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tier.id,
      amount: "120.500000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      effectiveFrom: new Date("2028-01-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: priceKey,
    });

    const expectedAudits: Array<{ action: string; entityType: string; entityId: string }> = [
      { action: BILLING_CATALOG_AUDIT_ACTIONS.PLAN_CREATED, entityType: "billing_plan", entityId: plan.id },
      { action: BILLING_CATALOG_AUDIT_ACTIONS.TIER_CREATED, entityType: "billing_plan_tier", entityId: tier.id },
      { action: BILLING_CATALOG_AUDIT_ACTIONS.PLAN_UPDATED, entityType: "billing_plan", entityId: plan.id },
      { action: BILLING_CATALOG_AUDIT_ACTIONS.TIER_UPDATED, entityType: "billing_plan_tier", entityId: tier.id },
      {
        action: BILLING_CATALOG_AUDIT_ACTIONS.PRICE_PUBLISHED,
        entityType: "billing_plan_price",
        entityId: price.id,
      },
    ];
    for (const expected of expectedAudits) {
      const rows = await getPool()
        .request()
        .input("userId", sql.UniqueIdentifier, ACTOR_USER_ID)
        .input("action", sql.NVarChar(80), expected.action)
        .input("entityType", sql.NVarChar(80), expected.entityType)
        .input("entityId", sql.UniqueIdentifier, expected.entityId)
        .query(`
          SELECT new_data
          FROM dbo.platform_audit_logs
          WHERE user_id = @userId
            AND action = @action
            AND entity_type = @entityType
            AND entity_id = @entityId
        `);
      assert.equal(rows.recordset.length, 1, `audit for ${expected.action} on ${expected.entityId}`);
      assert.ok(rows.recordset[0].new_data, `new_data for ${expected.action}`);
    }

    const keys = [planKey, tierKey, planPatchKey, tierPatchKey, priceKey];
    for (const key of keys) {
      const ledger = await getPool()
        .request()
        .input("key", sql.NVarChar(128), key)
        .query(`
          SELECT admin_request_key, result_snapshot
          FROM dbo.billing_catalog_admin_requests
          WHERE admin_request_key = @key
        `);
      assert.equal(ledger.recordset.length, 1, `ledger row for ${key}`);
      assert.ok(ledger.recordset[0].result_snapshot, `result_snapshot required for ${key}`);
    }

    const priceAudit = await getPool()
      .request()
      .input("entityId", sql.UniqueIdentifier, price.id)
      .query(`
        SELECT previous_data, new_data
        FROM dbo.platform_audit_logs
        WHERE entity_type = N'billing_plan_price'
          AND entity_id = @entityId
          AND action = N'${BILLING_CATALOG_AUDIT_ACTIONS.PRICE_PUBLISHED}'
      `);
    assert.equal(priceAudit.recordset.length, 1);
    assert.ok(priceAudit.recordset[0].previous_data == null);
    const newPrice = JSON.parse(String(priceAudit.recordset[0].new_data));
    assert.equal(normalizeDecimalString(String(newPrice.amount)), "120.5");
  });

  it("serializes concurrent REGULAR price publications on the same applicability", async () => {
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `CPX_${suffix}`,
      displayName: "Concurrent prices",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `conc-px-plan-${suffix}`,
    });
    const tier = await billingCommercialAdminService.createTier(plan.id, {
      tierCode: `CPXT_${suffix}`,
      displayName: "Tier",
      seatMin: 1,
      seatMax: 5,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `conc-px-tier-${suffix}`,
    });

    await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tier.id,
      amount: "75.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      effectiveFrom: new Date("2028-05-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `conc-seed-${suffix}`,
    });

    const effectiveFrom = new Date("2028-06-01T00:00:00.000Z");
    const results = await Promise.allSettled([
      billingCommercialAdminService.publishCatalogPriceVersion({
        billingPlanTierId: tier.id,
        amount: "80.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        effectiveFrom,
        actorUserId: ACTOR_USER_ID,
        adminRequestKey: `conc-price-a-${suffix}`,
      }),
      billingCommercialAdminService.publishCatalogPriceVersion({
        billingPlanTierId: tier.id,
        amount: "81.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        effectiveFrom,
        actorUserId: ACTOR_USER_ID,
        adminRequestKey: `conc-price-b-${suffix}`,
      }),
    ]);

    const fulfilled = results.filter((row) => row.status === "fulfilled");
    const rejected = results.filter((row) => row.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0].reason instanceof AppError);
    assert.equal((rejected[0].reason as AppError).code, "BILLING_PRICE_PERIOD_OVERLAP");

    const overlapProbe = await getPool()
      .request()
      .input("tierId", sql.UniqueIdentifier, tier.id)
      .input("effectiveFrom", sql.DateTime2, effectiveFrom)
      .query(`
        SELECT COUNT(*) AS c
        FROM dbo.billing_plan_prices
        WHERE billing_plan_tier_id = @tierId
          AND currency = N'USD'
          AND billing_period = N'MONTHLY'
          AND price_kind = N'REGULAR'
          AND effective_from = @effectiveFrom
      `);
    assert.equal(Number(overlapProbe.recordset[0]?.c ?? 0), 1);
  });

  it("exposes updated catalog price for new public subscriptions at effective instant", async () => {
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `PUB_${suffix}`,
      displayName: "Public offering",
      planKind: "STANDARD",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `pub-plan-${suffix}`,
    });
    const tier = await billingCommercialAdminService.createTier(plan.id, {
      tierCode: `PUBT_${suffix}`,
      displayName: "Public tier",
      seatMin: 1,
      seatMax: 50,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `pub-tier-${suffix}`,
    });
    await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tier.id,
      amount: "50.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `pub-price-bootstrap-${suffix}`,
    });
    await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      isPublicForNewSubscription: true,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `pub-visible-${suffix}`,
    });
    await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tier.id,
      amount: "199.990000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      effectiveFrom: new Date("2028-03-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `pub-price-${suffix}`,
    });

    const beforeOffer = await billingCommercialAdminService.listPlansAvailableForNewPublicSubscription(
      new Date("2028-02-01T00:00:00.000Z"),
    );
    const entryBefore = beforeOffer.find((row) => row.id === plan.id);
    const tierBefore = entryBefore?.tiers.find((row) => row.id === tier.id);
    assert.ok(!tierBefore?.prices.some((price) => normalizeDecimalString(price.amount) === "199.99"));

    const afterOffer = await billingCommercialAdminService.listPlansAvailableForNewPublicSubscription(
      new Date("2028-04-01T00:00:00.000Z"),
    );
    const entryAfter = afterOffer.find((row) => row.id === plan.id);
    assert.ok(entryAfter);
    const tierAfter = entryAfter.tiers.find((row) => row.id === tier.id);
    assert.ok(tierAfter);
    const regular = tierAfter.prices.find((price) => price.priceKind === "REGULAR");
    assert.ok(regular);
    assert.equal(normalizeDecimalString(regular.amount), "199.99");
  });

  it("migration 176 catalog admin schema is present", async () => {
    const cols = await getPool().request().query(`
      SELECT
        TYPE_NAME(c.user_type_id) AS type_name,
        c.max_length,
        c.is_nullable
      FROM sys.columns c
      INNER JOIN sys.tables t ON c.object_id = t.object_id
      WHERE t.name = N'billing_catalog_admin_requests'
        AND c.name = N'result_snapshot';
    `);
    assert.equal(cols.recordset.length, 1);
    assert.equal(String(cols.recordset[0].type_name).toLowerCase(), "nvarchar");
    assert.equal(Number(cols.recordset[0].max_length), -1);
    assert.equal(Number(cols.recordset[0].is_nullable), 0);
  });

  it("does not leave ledger rows after failed adminRequestKey reuse", async () => {
    const suffix = randomUUID().slice(0, 8);
    const key = `fail-ledger-${suffix}`;
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `FL_${suffix}`,
      displayName: "Fail ledger",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `fail-plan-${suffix}`,
    });

    await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      displayName: "First",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: key,
    });

    await assert.rejects(
      () =>
        billingCommercialAdminService.updatePlanMetadata(plan.id, {
          displayName: "Second",
          actorUserId: ACTOR_USER_ID,
          adminRequestKey: key,
        }),
      (error: unknown) => error instanceof AppError,
    );

    const ledger = await getPool()
      .request()
      .input("key", sql.NVarChar(128), key)
      .query(`
        SELECT result_snapshot
        FROM dbo.billing_catalog_admin_requests
        WHERE admin_request_key = @key
      `);
    assert.equal(ledger.recordset.length, 1);
    assert.ok(ledger.recordset[0].result_snapshot);
    const replay = JSON.parse(String(ledger.recordset[0].result_snapshot));
    assert.equal(replay.displayName, "First");
  });

  it("rolls back catalog mutation when adminRequestKey payload mismatches without new audit", async () => {
    const suffix = randomUUID().slice(0, 8);
    const key = `audit-rollback-${suffix}`;
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `AR_${suffix}`,
      displayName: "Audit rollback",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `ar-plan-${suffix}`,
    });

    const auditsBefore = await getPool()
      .request()
      .input("entityId", sql.UniqueIdentifier, plan.id)
      .query(`
        SELECT COUNT(*) AS c
        FROM dbo.platform_audit_logs
        WHERE entity_type = N'billing_plan'
          AND entity_id = @entityId
          AND action = N'${BILLING_CATALOG_AUDIT_ACTIONS.PLAN_UPDATED}'
      `);
    const beforeCount = Number(auditsBefore.recordset[0]?.c ?? 0);

    await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      displayName: "Stable",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: key,
    });

    await assert.rejects(
      () =>
        billingCommercialAdminService.updatePlanMetadata(plan.id, {
          displayName: "Different",
          actorUserId: ACTOR_USER_ID,
          adminRequestKey: key,
        }),
      (error: unknown) => error instanceof AppError,
    );

    const auditsAfter = await getPool()
      .request()
      .input("entityId", sql.UniqueIdentifier, plan.id)
      .query(`
        SELECT COUNT(*) AS c
        FROM dbo.platform_audit_logs
        WHERE entity_type = N'billing_plan'
          AND entity_id = @entityId
          AND action = N'${BILLING_CATALOG_AUDIT_ACTIONS.PLAN_UPDATED}'
      `);
    assert.equal(Number(auditsAfter.recordset[0]?.c ?? 0), beforeCount + 1);
    const planRow = await getPool()
      .request()
      .input("planId", sql.UniqueIdentifier, plan.id)
      .query(`SELECT display_name FROM dbo.billing_plans WHERE id = @planId`);
    assert.equal(String(planRow.recordset[0].display_name), "Stable");
  });

  it("preserves negotiated terms when catalog tier capacity changes", async () => {
    // CUSTOM + negotiated agreement: seatMax on terms may differ from tier catalog capacity.
    // STANDARD would reject seatMax 80 on a tier capped at 100 (BILLING_SUBSCRIPTION_TIER_CAPACITY_MISMATCH).
    const companyId = await seedDisposableCompany(`Capacity isolation ${randomUUID()}`);
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `CAP_${suffix}`,
      displayName: "Capacity",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `cap-plan-${suffix}`,
    });
    const tier = await billingCommercialAdminService.createTier(plan.id, {
      tierCode: `CAPT_${suffix}`,
      displayName: "Cap tier",
      seatMin: 1,
      seatMax: 100,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `cap-tier-${suffix}`,
    });
    const effectiveFrom = new Date("2028-09-01T00:00:00.000Z");
    const subscription = await billingNegotiatedContractService.createNegotiatedAgreement({
      companyId,
      billingPlanId: plan.id,
      billingPlanTierId: tier.id,
      effectiveFrom,
      agreedAmount: "500.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      seatMin: 1,
      seatMax: 80,
      actorUserId: ACTOR_USER_ID,
    });

    await billingCommercialAdminService.updateTierMetadata(tier.id, {
      seatMax: 120,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `cap-tier-patch-${suffix}`,
    });

    const terms = await billingSubscriptionService.getCurrentTerms(
      subscription.id,
      new Date("2028-10-01T00:00:00.000Z"),
    );
    assert.equal(terms?.seatMax, 80);
    assert.equal(normalizeDecimalString(terms?.agreedAmount ?? ""), "500");

    const tierRow = await getPool()
      .request()
      .input("tierId", sql.UniqueIdentifier, tier.id)
      .query(`SELECT seat_max FROM dbo.billing_plan_tiers WHERE id = @tierId`);
    assert.equal(Number(tierRow.recordset[0]?.seat_max ?? 0), 120);

    const termVersions = await getPool()
      .request()
      .input("subscriptionId", sql.UniqueIdentifier, subscription.id)
      .query(`
        SELECT COUNT(*) AS c
        FROM dbo.billing_subscription_terms
        WHERE billing_subscription_id = @subscriptionId
          AND cancelled_at IS NULL
      `);
    assert.equal(Number(termVersions.recordset[0]?.c ?? 0), 1);
  });

  it("rolls back catalog mutation and ledger when platform audit insert fails", async () => {
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `ARF_${suffix}`,
      displayName: "Audit fail rollback",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `arf-plan-${suffix}`,
    });
    const key = `arf-update-${suffix}`;
    const constraintName = `CK_din464_audit_block_${suffix.replace(/[^a-zA-Z0-9_]/g, "_")}`;

    const planIdLiteral = plan.id.trim().toUpperCase();
    await getPool().query(`
      ALTER TABLE dbo.platform_audit_logs
        ADD CONSTRAINT ${constraintName}
        CHECK (
          NOT (
            entity_id = '${planIdLiteral}'
            AND action = N'${BILLING_CATALOG_AUDIT_ACTIONS.PLAN_UPDATED}'
          )
        );
    `);

    try {
      await assert.rejects(
        () =>
          billingCommercialAdminService.updatePlanMetadata(plan.id, {
            description: "Should not persist",
            actorUserId: ACTOR_USER_ID,
            adminRequestKey: key,
          }),
        (error: unknown) => error instanceof Error,
      );

      const ledger = await getPool()
        .request()
        .input("key", sql.NVarChar(128), key)
        .query(`
          SELECT COUNT(*) AS c FROM dbo.billing_catalog_admin_requests WHERE admin_request_key = @key
        `);
      assert.equal(Number(ledger.recordset[0]?.c ?? 0), 0);

      const planRow = await getPool()
        .request()
        .input("planId", sql.UniqueIdentifier, plan.id)
        .query(`SELECT description FROM dbo.billing_plans WHERE id = @planId`);
      assert.equal(planRow.recordset[0]?.description ?? null, null);
    } finally {
      await getPool().request().query(`
        IF OBJECT_ID(N'dbo.${constraintName}', N'C') IS NOT NULL
          ALTER TABLE dbo.platform_audit_logs DROP CONSTRAINT ${constraintName};
      `);
    }
  });

  it("preserves contractual terms when catalog plan and tier are deactivated", async () => {
    const companyId = await seedDisposableCompany(`Deactivate ${randomUUID()}`);
    const suffix = randomUUID().slice(0, 8);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `DEA_${suffix}`,
      displayName: "Deactivate path",
      planKind: "CUSTOM",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `dea-plan-${suffix}`,
    });
    const tier = await billingCommercialAdminService.createTier(plan.id, {
      tierCode: `DEAT_${suffix}`,
      displayName: "Deactivate tier",
      seatMin: 1,
      seatMax: 50,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `dea-tier-${suffix}`,
    });
    const effectiveFrom = new Date("2028-12-01T00:00:00.000Z");
    const subscription = await billingNegotiatedContractService.createNegotiatedAgreement({
      companyId,
      billingPlanId: plan.id,
      billingPlanTierId: tier.id,
      effectiveFrom,
      agreedAmount: "400.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      seatMin: 1,
      seatMax: 40,
      actorUserId: ACTOR_USER_ID,
    });

    await billingCommercialAdminService.updateTierMetadata(tier.id, {
      isActive: false,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `dea-tier-off-${suffix}`,
    });
    await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      isActive: false,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `dea-plan-off-${suffix}`,
    });

    const at = new Date("2029-01-01T00:00:00.000Z");
    const terms = await billingSubscriptionService.getCurrentTerms(subscription.id, at);
    assert.ok(terms);
    assert.equal(terms.seatMax, 40);
    assert.equal(normalizeDecimalString(terms.agreedAmount), "400");

    const termCount = await getPool()
      .request()
      .input("subscriptionId", sql.UniqueIdentifier, subscription.id)
      .query(`
        SELECT COUNT(*) AS c
        FROM dbo.billing_subscription_terms
        WHERE billing_subscription_id = @subscriptionId
      `);
    assert.equal(Number(termCount.recordset[0]?.c ?? 0), 1);
  });

  it("matches billing_plan_prices.amount to DECIMAL(18,6) in SQL", async () => {
    const meta = await getPool().request().query(`
      SELECT c.precision, c.scale, TYPE_NAME(c.user_type_id) AS type_name
      FROM sys.columns c
      INNER JOIN sys.tables t ON c.object_id = t.object_id
      WHERE t.name = N'billing_plan_prices' AND c.name = N'amount';
    `);
    assert.equal(meta.recordset.length, 1);
    assert.equal(Number(meta.recordset[0].precision), 18);
    assert.equal(Number(meta.recordset[0].scale), 6);
    assert.equal(String(meta.recordset[0].type_name).toLowerCase(), "decimal");
  });

  it("creates a new subscription aligned with an updated catalog REGULAR price", async () => {
    const suffix = randomUUID().slice(0, 8);
    const companyId = await seedDisposableCompany(`New sub ${randomUUID()}`);
    const plan = await billingCommercialAdminService.createPlan({
      planCode: `NS_${suffix}`,
      displayName: "New sub plan",
      planKind: "STANDARD",
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `ns-plan-${suffix}`,
    });
    const tier = await billingCommercialAdminService.createTier(plan.id, {
      tierCode: `NST_${suffix}`,
      displayName: "New sub tier",
      seatMin: 1,
      seatMax: 25,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `ns-tier-${suffix}`,
    });
    await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tier.id,
      amount: "50.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `ns-price-bootstrap-${suffix}`,
    });
    await billingCommercialAdminService.updatePlanMetadata(plan.id, {
      isPublicForNewSubscription: true,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `ns-public-${suffix}`,
    });
    const effectiveFrom = new Date("2028-11-01T00:00:00.000Z");
    const published = await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tier.id,
      amount: "240.500000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      effectiveFrom,
      actorUserId: ACTOR_USER_ID,
      adminRequestKey: `ns-price-${suffix}`,
    });

    const activePrice = await billingPlanPriceRepository.findActiveAt({
      billingPlanTierId: tier.id,
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      at: effectiveFrom,
    });
    assert.ok(activePrice);
    assert.equal(activePrice.id, published.id);

    const created = await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      billingPlanTierId: tier.id,
      effectiveFrom,
      initialTerms: {
        agreedAmount: "240.500000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: 1,
        seatMax: 25,
        billingPlanPriceId: published.id,
        effectiveFrom,
      },
    });

    const terms = await billingSubscriptionService.getCurrentTerms(created.id, effectiveFrom);
    assert.ok(terms);
    assert.equal(normalizeDecimalString(terms.agreedAmount), "240.5");
    assert.equal(terms.billingPlanPriceId, published.id);
  });

  it("blocks migration 176 rollback while catalog admin ledger contains rows", async () => {
    const migrationsDir =
      process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");
    const rollbackScript = readFileSync(
      join(migrationsDir, "rollback", "176_billing_catalog_admin_platform_controls_rollback.sql"),
      "utf8",
    );
    const pool = getPool();
    await assert.rejects(
      () => applySqlScriptInTransaction(pool, rollbackScript),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.ok(message.includes("50176") || message.includes("Rollback blocked"));
        return true;
      },
    );

    const tableStillThere = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.billing_catalog_admin_requests', N'U') AS table_id
    `);
    assert.ok(tableStillThere.recordset[0]?.table_id);
  });

  describe("catalog HTTP on live SQL", () => {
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

    it("returns 403 for non-platform admin on catalog list", async () => {
      const regularUserId = randomUUID();
      await getPool()
        .request()
        .input("userId", sql.UniqueIdentifier, regularUserId)
        .query(`
          INSERT INTO dbo.users (id, name, email, password_hash, role, active, is_platform_admin)
          VALUES (
            @userId,
            N'Company Admin',
            N'company-admin-464@test.local',
            N'x',
            N'ADMIN',
            1,
            0
          );
        `);
      const response = await apiRequest(baseUrl, "/api/platform/billing/catalog", {
        token: signTestToken({
          userId: regularUserId,
          email: "company-admin-464@test.local",
          role: "ADMIN",
        }),
      });
      assert.equal(response.status, 403);
      assert.equal((response.body.error as { code?: string })?.code, "PLATFORM_ADMIN_REQUIRED");
    });

    it("creates a plan via HTTP with adminRequestKey", async () => {
      const suffix = randomUUID().slice(0, 8);
      const token = signTestToken({
        userId: ACTOR_USER_ID,
        email: "catalog-admin-464@test.local",
        role: "ADMIN",
      });
      const response = await apiRequest(baseUrl, "/api/platform/billing/catalog/plans", {
        method: "POST",
        token,
        body: {
          planCode: `HTTP_${suffix}`,
          displayName: "HTTP live",
          adminRequestKey: `http-live-${suffix}`,
        },
      });
      assert.equal(response.status, 201);
      const planId = String((response.body.data as { id?: string })?.id ?? "");
      assert.ok(planId);

      const ledger = await getPool()
        .request()
        .input("key", sql.NVarChar(128), `http-live-${suffix}`)
        .query(`
          SELECT entity_id, result_snapshot
          FROM dbo.billing_catalog_admin_requests
          WHERE admin_request_key = @key
        `);
      assert.equal(ledger.recordset.length, 1);
      assert.equal(String(ledger.recordset[0].entity_id).toUpperCase(), planId.toUpperCase());
      assert.ok(ledger.recordset[0].result_snapshot);
    });
  });
});