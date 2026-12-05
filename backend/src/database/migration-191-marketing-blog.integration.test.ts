/**
 * DIN-590 Fase 3 corrections — migration 191 integration identity + idempotency columns.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { getPool } from "./connection";
import { applySqlScriptInTransaction, stripLegacyDatabaseUse } from "./run-migrations";

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const read191Forward = (): string =>
  readFileSync(join(migrationsDir, "191_marketing_blog_phase3_corrections.sql"), "utf8");

describeDatabaseIntegration("migration 191 marketing blog phase 3 corrections", () => {
  before(async () => {
    await setupDatabaseIntegration();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("forward migration is idempotent and adds identity columns", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read191Forward()));
    const column = await pool.request().query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = N'dbo'
        AND TABLE_NAME = N'marketing_blog_integration_credentials'
        AND COLUMN_NAME = N'integration_identity_id'
    `);
    assert.equal(Boolean(column.recordset[0]), true);
  });
});