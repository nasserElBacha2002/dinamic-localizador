/**
 * DIN-642 Fase 1 — migration 197 on a disposable database only.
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
const MIGRATION_197 = "197_billing_commercial_promotions.sql";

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
  });
});
