/**
 * DIN-642 Fase 1 — migration 197 on a disposable database only.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { AppError } from "../errors/app-error";
import { billingCommercialPromotionService } from "../services/billing/billing-commercial-promotion.service";
import { getPool } from "./connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { assertIntegrationDdlAllowed } from "../test-helpers/integration-test-sql-guard";
import { isAnyEphemeralTestDatabaseName } from "../test-helpers/ephemeral-database-names";
import { applySqlScriptInTransaction, getAppliedMigrations } from "./run-migrations";
import { seedActiveBillingSubscription } from "../test-helpers/billing-subscription-fixture";

const integrationDbEnabled = process.env.DINAMIC_TEST_SQL_ACTIVE === "true";
const ephemeralBillingDdlAllowed = process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const MIGRATION_197 = "197_billing_commercial_promotions.sql";
const MIGRATION_199 = "199_billing_commercial_promotion_lifecycle.sql";
const MIGRATION_200 = "200_billing_commercial_promotion_cancellation_policy.sql";
const MIGRATION_201 = "201_billing_commercial_promotion_subscription_link.sql";
const MIGRATION_202 = "202_billing_commercial_promotion_public_website.sql";
const MIGRATION_203 = "203_company_registration_commercial_promotion_flow.sql";

/** Rollback/reapply of 197 alone drops later columns while system_migrations still lists 199/200. */
const ensurePromotionSchemaAfter197Rollback = async (pool: sql.ConnectionPool): Promise<void> => {
  const cols = await pool.request().query(`
    SELECT
      COL_LENGTH('dbo.billing_commercial_promotion_adhesions', 'commitment_started_on') AS lifecycle_col,
      COL_LENGTH('dbo.billing_commercial_promotions', 'cancellation_policy_json') AS cancellation_col;
  `);
  const applied = await getAppliedMigrations(pool);
  const row = cols.recordset[0] ?? {};
  if (row.lifecycle_col == null) {
    await applySqlScriptInTransaction(
      pool,
      readFileSync(join(migrationsDir, MIGRATION_199), "utf8"),
      applied.has(MIGRATION_199) ? undefined : { registerMigrationName: MIGRATION_199 },
    );
  }
  if (row.cancellation_col == null) {
    await applySqlScriptInTransaction(
      pool,
      readFileSync(join(migrationsDir, MIGRATION_200), "utf8"),
      applied.has(MIGRATION_200) ? undefined : { registerMigrationName: MIGRATION_200 },
    );
  }
  const subscriptionCol = await pool.request().query(`
    SELECT COL_LENGTH('dbo.billing_commercial_promotion_adhesions', 'billing_subscription_id') AS subscription_col
  `);
  if (subscriptionCol.recordset[0]?.subscription_col == null) {
    await applySqlScriptInTransaction(
      pool,
      readFileSync(join(migrationsDir, MIGRATION_201), "utf8"),
      applied.has(MIGRATION_201) ? undefined : { registerMigrationName: MIGRATION_201 },
    );
  }
  const publicWebsiteCol = await pool.request().query(`
    SELECT COL_LENGTH('dbo.billing_commercial_promotions', 'public_website_enabled') AS public_website_col
  `);
  if (publicWebsiteCol.recordset[0]?.public_website_col == null) {
    await applySqlScriptInTransaction(
      pool,
      readFileSync(join(migrationsDir, MIGRATION_202), "utf8"),
      applied.has(MIGRATION_202) ? undefined : { registerMigrationName: MIGRATION_202 },
    );
  }
  const flowConstraint = await pool.request().query(`
    SELECT cc.definition
    FROM sys.check_constraints cc
    WHERE cc.name = N'CK_company_registration_requests_registration_flow'
      AND cc.parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
  `);
  const flowDefinition = String(flowConstraint.recordset[0]?.definition ?? "");
  if (!flowDefinition.includes("COMMERCIAL_PROMOTION")) {
    await applySqlScriptInTransaction(
      pool,
      readFileSync(join(migrationsDir, MIGRATION_203), "utf8"),
      applied.has(MIGRATION_203) ? undefined : { registerMigrationName: MIGRATION_203 },
    );
  }
};

if (process.env.RUN_DB_INTEGRATION_TESTS === "true") {
  if (!integrationDbEnabled) {
    describe("migration 197 DIN-642 integration gate", () => {
      it("refuses silent skip when ephemeral integration session is not configured", () => {
        throw new Error(
          "RUN_DB_INTEGRATION_TESTS=true requires DINAMIC_TEST_SQL_ACTIVE and din_test_<uuid> database env.",
        );
      });
    });
  } else if (!ephemeralBillingDdlAllowed) {
    describe("migration 197 DIN-642 billing DDL gate", () => {
      it("refuses silent skip when INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED is not true", () => {
        throw new Error(
          "INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED=true is required for migration 197 proofs.",
        );
      });
    });
  }
}

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const describeMigration197 =
  integrationDbEnabled && ephemeralBillingDdlAllowed ? describeDatabaseIntegration : describe.skip;

describeMigration197("migration 197 DIN-642 commercial promotions", () => {
  before(async () => {
    await setupDatabaseIntegration();
    assertIntegrationDdlAllowed();
    const databaseName = String(
      (await getPool().request().query(`SELECT DB_NAME() AS database_name`)).recordset[0]?.database_name ??
        "",
    );
    assert.equal(isAnyEphemeralTestDatabaseName(databaseName), true);
    assert.notEqual(databaseName.toLowerCase(), "dinamic_attendance");
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("applies an empty promotion schema and does not seed Argentina 2027", async () => {
    const pool = getPool();
    const applied = await getAppliedMigrations(pool);
    if (!applied.has(MIGRATION_197)) {
      await applySqlScriptInTransaction(
        pool,
        readFileSync(join(migrationsDir, MIGRATION_197), "utf8"),
        { registerMigrationName: MIGRATION_197 },
      );
    }
    const tables = await pool.request().query(`
      SELECT name FROM sys.tables
      WHERE name IN (
        N'billing_commercial_promotions',
        N'billing_commercial_promotion_adhesions',
        N'billing_commercial_promotion_acceptances'
      );
    `);
    assert.equal(tables.recordset.length, 3);
    const rows = await pool.request().query(`
      SELECT COUNT(*) AS promotion_count FROM dbo.billing_commercial_promotions;
    `);
    assert.equal(Number(rows.recordset[0]?.promotion_count ?? 0), 0);
    const campaign = await pool.request().query(`
      SELECT COUNT(*) AS campaign_count
      FROM dbo.billing_commercial_promotions
      WHERE promotion_code = N'ARGENTINA_LAUNCH_2027';
    `);
    assert.equal(Number(campaign.recordset[0]?.campaign_count ?? 0), 0);
  });

  it("rolls back and reapplies migration 197 on empty disposable data", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(
      pool,
      readFileSync(join(migrationsDir, "rollback", "197_billing_commercial_promotions_rollback.sql"), "utf8"),
    );
    const missing = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') AS table_id
    `);
    assert.equal(missing.recordset[0]?.table_id, null);
    await applySqlScriptInTransaction(
      pool,
      readFileSync(join(migrationsDir, MIGRATION_197), "utf8"),
      { registerMigrationName: MIGRATION_197 },
    );
    const restored = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.fn_billing_promotion_adhesion_next_status', N'FN') AS function_id
    `);
    assert.notEqual(restored.recordset[0]?.function_id, null);
    await ensurePromotionSchemaAfter197Rollback(pool);
  });

  it("enforces acceptance, calendar, plan activity, isolation, and idempotency", async () => {
    const pool = getPool();
    await ensurePromotionSchemaAfter197Rollback(pool);
    const ownerId = randomUUID();
    const outsiderId = randomUUID();
    const readerId = randomUUID();
    const otherActorId = randomUUID();
    const companyA = randomUUID();
    const companyB = randomUUID();
    const companyC = randomUUID();
    const planId = randomUUID();
    const subscriptionA = randomUUID();
    const subscriptionB = randomUUID();
    const subscriptionC = randomUUID();
    const suffix = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();

    await pool
      .request()
      .input("ownerId", sql.UniqueIdentifier, ownerId)
      .input("outsiderId", sql.UniqueIdentifier, outsiderId)
      .input("readerId", sql.UniqueIdentifier, readerId)
      .input("otherActorId", sql.UniqueIdentifier, otherActorId)
      .input("companyA", sql.UniqueIdentifier, companyA)
      .input("companyB", sql.UniqueIdentifier, companyB)
      .input("companyC", sql.UniqueIdentifier, companyC)
      .input("planId", sql.UniqueIdentifier, planId)
      .input("planCode", sql.NVarChar(40), `FIX_${suffix}`)
      .query(`
        INSERT INTO dbo.users (id, name, email, password_hash, role, active)
        VALUES
          (@ownerId, N'Owner', CONCAT(N'owner-', CONVERT(nvarchar(36), @ownerId), N'@test.local'), N'x', N'ADMIN', 1),
          (@outsiderId, N'Outsider', CONCAT(N'out-', CONVERT(nvarchar(36), @outsiderId), N'@test.local'), N'x', N'ADMIN', 1),
          (@readerId, N'Reader', CONCAT(N'reader-', CONVERT(nvarchar(36), @readerId), N'@test.local'), N'x', N'ADMIN', 1),
          (@otherActorId, N'Other', CONCAT(N'other-', CONVERT(nvarchar(36), @otherActorId), N'@test.local'), N'x', N'ADMIN', 1);
        INSERT INTO dbo.companies (id, name, default_timezone, status)
        VALUES
          (@companyA, N'Promo A', N'America/Argentina/Buenos_Aires', N'ACTIVE'),
          (@companyB, N'Promo B', N'America/Argentina/Buenos_Aires', N'ACTIVE'),
          (@companyC, N'Promo C', N'America/Argentina/Buenos_Aires', N'ACTIVE');
        INSERT INTO dbo.user_company_memberships (user_id, company_id, role, status, is_default)
        VALUES
          (@ownerId, @companyA, N'OWNER', N'ACTIVE', 1),
          (@readerId, @companyA, N'READ_ONLY', N'ACTIVE', 0),
          (@otherActorId, @companyA, N'OWNER', N'ACTIVE', 0),
          (@otherActorId, @companyB, N'OWNER', N'ACTIVE', 0),
          (@otherActorId, @companyC, N'OWNER', N'ACTIVE', 0);
        INSERT INTO dbo.billing_plans (id, plan_code, display_name, is_active)
        VALUES (@planId, @planCode, N'Plan de prueba', 1);
      `);

    await seedActiveBillingSubscription({
      subscriptionId: subscriptionA,
      companyId: companyA,
      billingPlanId: planId,
      effectiveFrom: "2027-01-01",
    });
    await seedActiveBillingSubscription({
      subscriptionId: subscriptionB,
      companyId: companyB,
      billingPlanId: planId,
      effectiveFrom: "2027-01-01",
    });
    await seedActiveBillingSubscription({
      subscriptionId: subscriptionC,
      companyId: companyC,
      billingPlanId: planId,
      effectiveFrom: "2027-01-01",
    });

    const promotion = await billingCommercialPromotionService.createPromotion({
      promotionCode: `FIX_${suffix}`,
      displayName: "Promoción de revisión",
      billingPlanId: planId,
      referenceCurrency: "USD",
      referenceMonthlyAmount: "300",
      termsVersion: "rev-1",
      stages: [
        {
          stageOrder: 1,
          stageKind: "TRIAL_NO_COMMITMENT",
          periodCount: 1,
          contractualCommitment: false,
        },
      ],
      cancellationPolicy: { kind: "NONE" },
      actorUserId: otherActorId,
      referenceNow: new Date("2027-02-15T15:00:00.000Z"),
    });
    await billingCommercialPromotionService.publishPromotion({
      promotionId: promotion.id,
      actorUserId: otherActorId,
      referenceNow: new Date("2027-02-15T15:00:00.000Z"),
    });

    const created = await billingCommercialPromotionService.createAdhesion({
      companyId: companyA,
      promotionId: promotion.id,
      billingSubscriptionId: subscriptionA,
      effectiveStartOn: "2027-02-01",
      actorUserId: otherActorId,
      idempotencyKey: `create-${suffix}`,
      referenceNow: new Date("2027-02-15T15:00:00.000Z"),
    });
    assert.equal(created.idempotentReplay, false);
    assert.equal(created.record.adhesion.status, "PENDING");

    const replay = await billingCommercialPromotionService.createAdhesion({
      companyId: companyA,
      promotionId: promotion.id,
      billingSubscriptionId: subscriptionA,
      effectiveStartOn: "2027-02-01",
      actorUserId: otherActorId,
      idempotencyKey: `create-${suffix}`,
      referenceNow: new Date("2027-02-15T15:00:00.000Z"),
    });
    assert.equal(replay.idempotentReplay, true);
    await assert.rejects(
      () =>
        billingCommercialPromotionService.createAdhesion({
          companyId: companyA,
          promotionId: promotion.id,
          billingSubscriptionId: subscriptionA,
          effectiveStartOn: "2027-02-01",
          actorUserId: ownerId,
          idempotencyKey: `create-${suffix}`,
          referenceNow: new Date("2027-02-15T15:00:00.000Z"),
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
    );

    await assert.rejects(
      () =>
        billingCommercialPromotionService.transitionAdhesion({
          companyId: companyA,
          adhesionId: created.record.adhesion.id,
          toStatus: "TRIAL",
          actorUserId: otherActorId,
          idempotencyKey: `early-${suffix}`,
          referenceNow: new Date("2027-01-15T15:00:00.000Z"),
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_STAGE_NOT_STARTED",
    );

    const trial = await billingCommercialPromotionService.transitionAdhesion({
      companyId: companyA,
      adhesionId: created.record.adhesion.id,
      toStatus: "TRIAL",
      actorUserId: otherActorId,
      idempotencyKey: `trial-${suffix}`,
      referenceNow: new Date("2027-02-15T15:00:00.000Z"),
    });
    assert.equal(trial.record.adhesion.status, "TRIAL");
    await assert.rejects(
      () =>
        billingCommercialPromotionService.transitionAdhesion({
          companyId: companyA,
          adhesionId: created.record.adhesion.id,
          toStatus: "TRIAL",
          actorUserId: otherActorId,
          idempotencyKey: `trial-again-${suffix}`,
          referenceNow: new Date("2027-02-15T15:00:00.000Z"),
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
    );

    await billingCommercialPromotionService.transitionAdhesion({
      companyId: companyA,
      adhesionId: created.record.adhesion.id,
      toStatus: "AWAITING_ACCEPTANCE",
      actorUserId: otherActorId,
      idempotencyKey: `await-${suffix}`,
      referenceNow: new Date("2027-02-15T15:00:00.000Z"),
    });
    await assert.rejects(
      () =>
        billingCommercialPromotionService.transitionAdhesion({
          companyId: companyA,
          adhesionId: created.record.adhesion.id,
          toStatus: "TRIAL",
          actorUserId: otherActorId,
          idempotencyKey: `leave-${suffix}`,
          referenceNow: new Date("2027-02-15T15:00:00.000Z"),
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
    );
    await assert.rejects(
      () =>
        billingCommercialPromotionService.recordAcceptance({
          companyId: companyA,
          adhesionId: created.record.adhesion.id,
          acceptedByUserId: outsiderId,
          idempotencyKey: `accept-out-${suffix}`,
          termsVersion: "rev-1",
          conditionsDigest: created.record.adhesion.conditionsDigest,
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_ACCEPTANCE_FORBIDDEN",
    );
    await assert.rejects(
      () =>
        billingCommercialPromotionService.recordAcceptance({
          companyId: companyA,
          adhesionId: created.record.adhesion.id,
          acceptedByUserId: readerId,
          idempotencyKey: `accept-reader-${suffix}`,
          termsVersion: "rev-1",
          conditionsDigest: created.record.adhesion.conditionsDigest,
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_ACCEPTANCE_FORBIDDEN",
    );
    await assert.rejects(
      () =>
        billingCommercialPromotionService.recordAcceptance({
          companyId: companyA,
          adhesionId: created.record.adhesion.id,
          acceptedByUserId: ownerId,
          idempotencyKey: `accept-stale-${suffix}`,
          termsVersion: "rev-0",
          conditionsDigest: created.record.adhesion.conditionsDigest,
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_ACCEPTANCE_IMMUTABLE",
    );
    const acceptance = await billingCommercialPromotionService.recordAcceptance({
      companyId: companyA,
      adhesionId: created.record.adhesion.id,
      acceptedByUserId: ownerId,
      idempotencyKey: `accept-${suffix}`,
      termsVersion: "rev-1",
      conditionsDigest: created.record.adhesion.conditionsDigest,
      referenceNow: new Date("2027-02-16T15:00:00.000Z"),
    });
    assert.equal(acceptance.idempotentReplay, false);
    const acceptedAgain = await billingCommercialPromotionService.recordAcceptance({
      companyId: companyA,
      adhesionId: created.record.adhesion.id,
      acceptedByUserId: ownerId,
      idempotencyKey: `accept-${suffix}`,
      termsVersion: "rev-1",
      conditionsDigest: created.record.adhesion.conditionsDigest,
    });
    assert.equal(acceptedAgain.idempotentReplay, true);

    const resumed = await billingCommercialPromotionService.transitionAdhesion({
      companyId: companyA,
      adhesionId: created.record.adhesion.id,
      toStatus: "TRIAL",
      actorUserId: otherActorId,
      idempotencyKey: `resume-${suffix}`,
      referenceNow: new Date("2027-02-16T15:00:00.000Z"),
    });
    assert.equal(resumed.record.adhesion.status, "TRIAL");

    await assert.rejects(
      () =>
        pool
          .request()
          .input("companyId", sql.UniqueIdentifier, companyA)
          .input("adhesionId", sql.UniqueIdentifier, created.record.adhesion.id)
          .query(`
            UPDATE dbo.billing_commercial_promotion_adhesions
            SET conditions_digest = REPLICATE(N'b', 64), updated_at = SYSUTCDATETIME()
            WHERE company_id = @companyId AND id = @adhesionId
          `),
      (error: unknown) => {
        const candidate = error as { number?: number; originalError?: { number?: number } };
        return (candidate.number ?? candidate.originalError?.number) === 50197;
      },
    );
    await assert.rejects(
      () =>
        pool
          .request()
          .input("companyId", sql.UniqueIdentifier, companyA)
          .input("adhesionId", sql.UniqueIdentifier, created.record.adhesion.id)
          .query(`
            UPDATE dbo.billing_commercial_promotion_adhesions
            SET status = N'BONIFIED', updated_at = SYSUTCDATETIME()
            WHERE company_id = @companyId AND id = @adhesionId
          `),
      (error: unknown) => {
        const candidate = error as { number?: number; originalError?: { number?: number } };
        return (candidate.number ?? candidate.originalError?.number) === 50197;
      },
    );

    await assert.rejects(
      () =>
        billingCommercialPromotionService.getAdhesion({
          companyId: companyB,
          adhesionId: created.record.adhesion.id,
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_ADHESION_NOT_FOUND",
    );

    await pool
      .request()
      .input("planId", sql.UniqueIdentifier, planId)
      .query(`UPDATE dbo.billing_plans SET is_active = 0 WHERE id = @planId`);
    const stillThere = await billingCommercialPromotionService.getAdhesion({
      companyId: companyA,
      adhesionId: created.record.adhesion.id,
      referenceNow: new Date("2027-02-16T15:00:00.000Z"),
    });
    assert.equal(stillThere.adhesion.status, "TRIAL");
    await assert.rejects(
      () =>
        billingCommercialPromotionService.createAdhesion({
          companyId: companyB,
          promotionId: promotion.id,
          billingSubscriptionId: subscriptionB,
          effectiveStartOn: "2027-02-01",
          actorUserId: otherActorId,
          idempotencyKey: `inactive-${suffix}`,
          referenceNow: new Date("2027-02-16T15:00:00.000Z"),
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_PLAN_INACTIVE",
    );

    await pool
      .request()
      .input("planId", sql.UniqueIdentifier, planId)
      .query(`UPDATE dbo.billing_plans SET is_active = 1 WHERE id = @planId`);
    const raced = await Promise.allSettled([
      billingCommercialPromotionService.createAdhesion({
        companyId: companyC,
        promotionId: promotion.id,
        billingSubscriptionId: subscriptionC,
        effectiveStartOn: "2027-02-01",
        actorUserId: otherActorId,
        idempotencyKey: `race-a-${suffix}`,
        referenceNow: new Date("2027-02-16T15:00:00.000Z"),
      }),
      billingCommercialPromotionService.createAdhesion({
        companyId: companyC,
        promotionId: promotion.id,
        billingSubscriptionId: subscriptionC,
        effectiveStartOn: "2027-02-01",
        actorUserId: otherActorId,
        idempotencyKey: `race-b-${suffix}`,
        referenceNow: new Date("2027-02-16T15:00:00.000Z"),
      }),
    ]);
    const fulfilled = raced.filter((item) => item.status === "fulfilled");
    const rejected = raced.filter((item) => item.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const rejectedError = (rejected[0] as PromiseRejectedResult).reason as AppError;
    assert.ok(
      rejectedError.code === "BILLING_PROMOTION_ADHESION_EXISTS" ||
        rejectedError.code === "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
    );
    const count = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyC)
      .query(`
        SELECT COUNT(*) AS adhesion_count
        FROM dbo.billing_commercial_promotion_adhesions
        WHERE company_id = @companyId
      `);
    assert.equal(Number(count.recordset[0]?.adhesion_count ?? 0), 1);
  });

  it("blocks rollback while promotions or adhesions exist", async () => {
    const pool = getPool();
    await ensurePromotionSchemaAfter197Rollback(pool);
    const actorId = randomUUID();
    const planId = randomUUID();
    const promotionId = randomUUID();
    const suffix = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
    await pool
      .request()
      .input("actorId", sql.UniqueIdentifier, actorId)
      .input("planId", sql.UniqueIdentifier, planId)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .input("planCode", sql.NVarChar(40), `RB197_${suffix}`)
      .input("promotionCode", sql.NVarChar(40), `RB197P_${suffix}`)
      .query(`
        INSERT INTO dbo.users (id, name, email, password_hash, role, active)
        VALUES (
          @actorId,
          N'Rollback guard',
          CONCAT(N'rb197-', CONVERT(nvarchar(36), @actorId), N'@test.local'),
          N'x',
          N'ADMIN',
          1
        );
        INSERT INTO dbo.billing_plans (id, plan_code, display_name, is_active)
        VALUES (@planId, @planCode, N'Rollback guard plan', 1);
        INSERT INTO dbo.billing_commercial_promotions (
          id,
          promotion_code,
          display_name,
          status,
          billing_plan_id,
          reference_currency,
          reference_monthly_amount,
          terms_version,
          created_by_user_id,
          created_at,
          updated_at
        )
        VALUES (
          @promotionId,
          @promotionCode,
          N'Rollback guard promo',
          N'DRAFT',
          @planId,
          N'USD',
          300,
          N'rb197-v1',
          @actorId,
          SYSUTCDATETIME(),
          SYSUTCDATETIME()
        );
      `);
    await assert.rejects(
      () =>
        applySqlScriptInTransaction(
          pool,
          readFileSync(join(migrationsDir, "rollback", "197_billing_commercial_promotions_rollback.sql"), "utf8"),
        ),
      (error: unknown) => {
        const candidate = error as { number?: number; originalError?: { number?: number }; message?: string };
        const number = candidate.number ?? candidate.originalError?.number;
        const message = String(candidate.message ?? candidate.originalError ?? "");
        return number === 50197 || message.includes("contain data");
      },
    );
    const table = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.billing_commercial_promotions', N'U') AS table_id
    `);
    assert.notEqual(table.recordset[0]?.table_id, null);
  });
});
