/**
 * Migration 175 — commercial seat quota rollback/redo on disposable SQL Server.
 * Enable: RUN_DB_INTEGRATION_TESTS=true
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import sql from "mssql";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { getPool } from "./connection";
import { applySqlScriptInTransaction, stripLegacyDatabaseUse } from "./run-migrations";

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const read175Forward = (): string =>
  readFileSync(join(migrationsDir, "175_commercial_seat_quota.sql"), "utf8");

const read175Rollback = (): string =>
  readFileSync(join(migrationsDir, "rollback", "175_commercial_seat_quota_rollback.sql"), "utf8");

const columnExistsOnTable = async (schema: string, table: string, column: string): Promise<boolean> => {
  const result = await getPool()
    .request()
    .input("schema", sql.NVarChar(128), schema)
    .input("table", sql.NVarChar(128), table)
    .input("column", sql.NVarChar(128), column)
    .query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table AND COLUMN_NAME = @column
    `);
  return Boolean(result.recordset[0]);
};

const companySettingsQuotaColumnExists = async (): Promise<boolean> =>
  columnExistsOnTable("dbo", "company_settings", "commercial_seat_quota_mode");

const tableExists = async (name: string): Promise<boolean> => {
  const result = await getPool()
    .request()
    .input("name", sql.NVarChar(128), name)
    .query(`
      SELECT 1 AS found FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = @name
    `);
  return Boolean(result.recordset[0]);
};

describeDatabaseIntegration("migration 175 commercial seat quota rollback", () => {
  before(async () => {
    await setupDatabaseIntegration();
    assert.equal(await companySettingsQuotaColumnExists(), true);
    assert.equal(await tableExists("commercial_seat_quota_events"), true);
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("rolls back and reapplies 175 on disposable database", async () => {
    const pool = getPool();
    const rollbackScript = stripLegacyDatabaseUse(read175Rollback());
    await applySqlScriptInTransaction(pool, rollbackScript);

    assert.equal(await tableExists("commercial_seat_quota_events"), false);
    assert.equal(await companySettingsQuotaColumnExists(), false);

    const forwardScript = stripLegacyDatabaseUse(read175Forward());
    await applySqlScriptInTransaction(pool, forwardScript);

    assert.equal(await tableExists("commercial_seat_quota_events"), true);
    assert.equal(await companySettingsQuotaColumnExists(), true);
  });
});