/**
 * DIN-634 Fase 5 — migration 196 financial suspensions.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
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
const MIGRATION_196 = "196_billing_financial_suspensions.sql";

if (process.env.RUN_DB_INTEGRATION_TESTS === "true") {
  if (!integrationDbEnabled) {
    describe("migration 196 DIN-634 integration gate", () => {
      it("refuses silent skip when ephemeral integration session is not configured", () => {
        throw new Error(
          "RUN_DB_INTEGRATION_TESTS=true requires DINAMIC_TEST_SQL_ACTIVE and din_test_<uuid> database env.",
        );
      });
    });
  } else if (!ephemeralBillingDdlAllowed) {
    describe("migration 196 DIN-634 billing DDL gate", () => {
      it("refuses silent skip when INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED is not true", () => {
        throw new Error(
          "INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED=true is required for migration 196 suspension proofs.",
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

const describeMigration196 =
  integrationDbEnabled && ephemeralBillingDdlAllowed
    ? describeDatabaseIntegration
    : describe.skip;

describeMigration196("migration 196 DIN-634 financial suspensions", () => {
  before(async () => {
    await setupDatabaseIntegration();
    await assertFinancialTestDatabaseContext();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("applies migration 196 when 195 is present", async () => {
    const pool = getPool();
    const applied = await getAppliedMigrations(pool);
    if (!applied.has(MIGRATION_195)) {
      await applySqlScriptInTransaction(pool, readMigration(MIGRATION_195), {
        registerMigrationName: MIGRATION_195,
      });
    }
    if (!applied.has(MIGRATION_196)) {
      await applySqlScriptInTransaction(pool, readMigration(MIGRATION_196), {
        registerMigrationName: MIGRATION_196,
      });
    }

    const tables = await pool.request().query(`
      SELECT name FROM sys.tables
      WHERE name IN (
        N'billing_financial_suspensions',
        N'billing_financial_suspension_obligations',
        N'billing_financial_suspension_worker_cursors'
      );
    `);
    assert.equal(tables.recordset.length, 3);

    const compositeFk = await pool.request().query(`
      SELECT name FROM sys.foreign_keys
      WHERE name IN (N'FK_bfso_suspension_company', N'FK_bfso_obligation_company');
    `);
    assert.equal(compositeFk.recordset.length, 2);
  });

  it("rolls back and reapplies migration 196 on empty disposable data", async () => {
    const pool = getPool();
    const rollbackScript = readRollback("196_billing_financial_suspensions_rollback.sql");
    await applySqlScriptInTransaction(pool, rollbackScript);

    const missing = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') AS table_id
    `);
    assert.equal(missing.recordset[0]?.table_id, null);

    await applySqlScriptInTransaction(pool, readMigration(MIGRATION_196), {
      registerMigrationName: MIGRATION_196,
    });
    const present = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.billing_financial_suspensions', N'U') AS table_id
    `);
    assert.notEqual(present.recordset[0]?.table_id, null);
  });

  it("exposes notification reference checks for suspension kinds", async () => {
    const pool = getPool();
    const checks = await pool.request().query(`
      SELECT name FROM sys.check_constraints
      WHERE name IN (
        N'CK_bfnd_suspension_episode_requires_id',
        N'CK_bfnd_suspension_proximity_requires_obligation',
        N'CK_bfs_resolved_after_started'
      );
    `);
    assert.equal(checks.recordset.length, 3);
  });
});