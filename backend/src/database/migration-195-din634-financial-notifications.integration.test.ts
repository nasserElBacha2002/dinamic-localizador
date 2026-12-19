/**
 * DIN-634 Fase 4 — migration 195 financial notification deliveries.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "./connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { assertIntegrationDdlAllowed } from "../test-helpers/integration-test-sql-guard";
import { isAnyEphemeralTestDatabaseName } from "../test-helpers/ephemeral-database-names";
import { applySqlScriptInTransaction, getAppliedMigrations } from "./run-migrations";

const integrationDbEnabled = process.env.DINAMIC_TEST_SQL_ACTIVE === "true";
const ephemeralBillingDdlAllowed = process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const MIGRATION_195 = "195_billing_financial_notification_deliveries.sql";

if (process.env.RUN_DB_INTEGRATION_TESTS === "true") {
  if (!integrationDbEnabled) {
    describe("migration 195 DIN-634 integration gate", () => {
      it("refuses silent skip when ephemeral integration session is not configured", () => {
        throw new Error(
          "RUN_DB_INTEGRATION_TESTS=true requires DINAMIC_TEST_SQL_ACTIVE and din_test_<uuid> database env.",
        );
      });
    });
  } else if (!ephemeralBillingDdlAllowed) {
    describe("migration 195 DIN-634 billing DDL gate", () => {
      it("refuses silent skip when INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED is not true", () => {
        throw new Error(
          "INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED=true is required for migration 195 notification proofs.",
        );
      });
    });
  }
}

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const readMigration = (file: string): string =>
  readFileSync(join(migrationsDir, file), "utf8");

const readRollback = (file: string): string =>
  readFileSync(join(migrationsDir, "rollback", file), "utf8");

const assertFinancialTestDatabaseContext = async (): Promise<void> => {
  assertIntegrationDdlAllowed();
  const databaseName = String(
    (await getPool().request().query(`SELECT DB_NAME() AS database_name`)).recordset[0]
      ?.database_name ?? "",
  );
  assert.equal(isAnyEphemeralTestDatabaseName(databaseName), true);
  assert.notEqual(databaseName.toLowerCase(), "dinamic_attendance");
};

type NotificationFixtureIds = {
  deliveryId: string;
  companyId: string;
  deduplicationKey: string;
};

const seedNotificationFixture = async (): Promise<NotificationFixtureIds> => {
  const deliveryId = randomUUID();
  const companyId = randomUUID();
  const userId = randomUUID();
  const planId = randomUUID();
  const subscriptionId = randomUUID();
  const termId = randomUUID();
  const obligationId = randomUUID();
  const deduplicationKey = (
    randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "").slice(0, 32)
  ).slice(0, 64);
  const recipientEmail = `migration195-${deliveryId.slice(0, 8)}@din634.test`;

  const pool = getPool();
  await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("userId", sql.UniqueIdentifier, userId)
    .input("email", sql.NVarChar(255), recipientEmail)
    .query(`
      INSERT INTO dbo.companies (id, name, default_timezone, status)
      VALUES (@companyId, N'Migration 195', N'America/Argentina/Buenos_Aires', N'ACTIVE');
      INSERT INTO dbo.users (id, name, email, password_hash, role, active)
      VALUES (@userId, N'Owner', @email, N'hash', N'ADMIN', 1);
      INSERT INTO dbo.user_company_memberships (user_id, company_id, role, status, is_default)
      VALUES (@userId, @companyId, N'OWNER', N'ACTIVE', 1);
    `);

  await pool
    .request()
    .input("planId", sql.UniqueIdentifier, planId)
    .input("code", sql.NVarChar(64), `PLAN-${randomUUID().slice(0, 8).toUpperCase()}`)
    .query(`
      INSERT INTO dbo.billing_plans (id, plan_code, display_name, plan_kind, is_active)
      VALUES (@planId, @code, N'M195', N'CUSTOM', 1);
    `);

  await pool
    .request()
    .input("subscriptionId", sql.UniqueIdentifier, subscriptionId)
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("planId", sql.UniqueIdentifier, planId)
    .input("termId", sql.UniqueIdentifier, termId)
    .input("obligationId", sql.UniqueIdentifier, obligationId)
    .input("userId", sql.UniqueIdentifier, userId)
    .query(`
      INSERT INTO dbo.billing_subscriptions (
        id, company_id, billing_plan_id, subscription_status, effective_from
      )
      VALUES (@subscriptionId, @companyId, @planId, N'ACTIVE', '2030-01-01T00:00:00.000Z');
      INSERT INTO dbo.billing_subscription_terms (
        id, billing_subscription_id, agreed_amount, currency, billing_period,
        price_kind, seat_min, seat_max, effective_from, contract_kind
      )
      VALUES (
        @termId, @subscriptionId, 100.000000, N'USD', N'MONTHLY',
        N'REGULAR', 1, 10, '2030-01-01T00:00:00.000Z', N'STANDARD_PAID'
      );
      INSERT INTO dbo.billing_financial_obligations (
        id, company_id, billing_subscription_id, billing_subscription_term_id,
        contract_period_start, contract_period_end,
        snapshot_agreed_amount, snapshot_currency,
        settlement_agreed_amount, settlement_currency,
        due_at, created_by_user_id
      )
      VALUES (
        @obligationId, @companyId, @subscriptionId, @termId,
        '2030-01-01T00:00:00.000Z', '2030-02-01T00:00:00.000Z',
        100.000000, N'USD', 100.000000, N'USD',
        '2030-02-08T00:00:00.000Z', @userId
      );
    `);

  const insert = await pool
    .request()
    .input("deliveryId", sql.UniqueIdentifier, deliveryId)
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("obligationId", sql.UniqueIdentifier, obligationId)
    .input("email", sql.NVarChar(255), recipientEmail)
    .input("deduplicationKey", sql.Char(64), deduplicationKey)
    .query(`
      INSERT INTO dbo.billing_financial_notification_deliveries (
        id,
        company_id,
        billing_financial_obligation_id,
        notification_kind,
        recipient_email,
        scheduled_at,
        delivery_status,
        deduplication_key
      )
      VALUES (
        @deliveryId,
        @companyId,
        @obligationId,
        N'NEW_OBLIGATION',
        @email,
        SYSUTCDATETIME(),
        N'PENDING',
        @deduplicationKey
      );
      SELECT @@ROWCOUNT AS inserted_rows;
    `);
  assert.equal(insert.recordset[0]?.inserted_rows, 1);
  return { deliveryId, companyId, deduplicationKey };
};

const cleanupNotificationFixture = async (fixture: NotificationFixtureIds): Promise<void> => {
  await getPool()
    .request()
    .input("deliveryId", fixture.deliveryId)
    .input("companyId", sql.UniqueIdentifier, fixture.companyId)
    .query(`
      DELETE FROM dbo.billing_financial_notification_deliveries WHERE id = @deliveryId;
      IF OBJECT_ID(N'dbo.TR_billing_financial_obligations_immutable', N'TR') IS NOT NULL
        DISABLE TRIGGER dbo.TR_billing_financial_obligations_immutable ON dbo.billing_financial_obligations;
      DELETE FROM dbo.billing_financial_obligations WHERE company_id = @companyId;
      IF OBJECT_ID(N'dbo.TR_billing_financial_obligations_immutable', N'TR') IS NOT NULL
        ENABLE TRIGGER dbo.TR_billing_financial_obligations_immutable ON dbo.billing_financial_obligations;
      DELETE FROM dbo.billing_subscription_terms WHERE billing_subscription_id IN (
        SELECT id FROM dbo.billing_subscriptions WHERE company_id = @companyId
      );
      DELETE FROM dbo.billing_subscriptions WHERE company_id = @companyId;
      DELETE FROM dbo.user_company_memberships WHERE company_id = @companyId;
      DELETE FROM dbo.users
      WHERE email LIKE N'migration195-%@din634.test'
        AND NOT EXISTS (
          SELECT 1 FROM dbo.user_company_memberships m WHERE m.user_id = users.id
        );
      DELETE FROM dbo.companies WHERE id = @companyId;
    `);
};

const describeMigration195 =
  integrationDbEnabled && ephemeralBillingDdlAllowed
    ? describeDatabaseIntegration
    : describe.skip;

describeMigration195("migration 195 DIN-634 financial notification deliveries", () => {
  before(async () => {
    await setupDatabaseIntegration();
    await assertFinancialTestDatabaseContext();
    const applied = await getAppliedMigrations(getPool());
    if (!applied.has(MIGRATION_195)) {
      await applySqlScriptInTransaction(getPool(), readMigration(MIGRATION_195), {
        registerMigrationName: MIGRATION_195,
      });
    }
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("applies migration 195 and exposes notification delivery table", async () => {
    const applied = await getAppliedMigrations(getPool());
    assert.ok(applied.has(MIGRATION_195));

    const column = await getPool()
      .request()
      .query(`
        SELECT DATA_TYPE AS data_type, CHARACTER_MAXIMUM_LENGTH AS max_len
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = N'dbo'
          AND TABLE_NAME = N'billing_financial_notification_deliveries'
          AND COLUMN_NAME = N'deduplication_key'
      `);
    assert.equal(column.recordset[0]?.data_type, "char");
    assert.equal(column.recordset[0]?.max_len, 64);
  });

  it("rejects rollback when notification deliveries contain data", async () => {
    const fixture = await seedNotificationFixture();
    try {
      await assert.rejects(
        () =>
          applySqlScriptInTransaction(
            getPool(),
            readRollback("195_billing_financial_notification_deliveries_rollback.sql"),
          ),
        /notification deliveries contain data/i,
      );
    } finally {
      await cleanupNotificationFixture(fixture);
    }
  });

  it("rolls back and reapplies migration 195 restoring schema and marker", async () => {
    const pool = getPool();
    const appliedBefore = await getAppliedMigrations(pool);
    if (appliedBefore.has("196_billing_financial_suspensions.sql")) {
      await applySqlScriptInTransaction(
        pool,
        readRollback("196_billing_financial_suspensions_rollback.sql"),
      );
    }
    await applySqlScriptInTransaction(
      pool,
      readRollback("195_billing_financial_notification_deliveries_rollback.sql"),
    );
    const tableMissing = await pool
      .request()
      .query(`SELECT OBJECT_ID(N'dbo.billing_financial_notification_deliveries', N'U') AS table_id`);
    assert.equal(tableMissing.recordset[0]?.table_id, null);
    let applied = await getAppliedMigrations(pool);
    assert.equal(applied.has(MIGRATION_195), false);

    await applySqlScriptInTransaction(pool, readMigration(MIGRATION_195), {
      registerMigrationName: MIGRATION_195,
    });
    applied = await getAppliedMigrations(pool);
    assert.equal(applied.has(MIGRATION_195), true);
    if (appliedBefore.has("196_billing_financial_suspensions.sql")) {
      await applySqlScriptInTransaction(pool, readMigration("196_billing_financial_suspensions.sql"), {
        registerMigrationName: "196_billing_financial_suspensions.sql",
      });
    }
  });
});