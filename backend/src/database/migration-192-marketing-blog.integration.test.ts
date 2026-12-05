/**
 * DIN-590 Fase 3 R2 — migration 192 idempotency identity scope.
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

const read192Forward = (): string =>
  readFileSync(join(migrationsDir, "192_marketing_blog_idempotency_identity.sql"), "utf8");

const read192Rollback = (): string =>
  readFileSync(
    join(migrationsDir, "rollback/192_marketing_blog_idempotency_identity_rollback.sql"),
    "utf8",
  );

describeDatabaseIntegration("migration 192 marketing blog idempotency identity", () => {
  before(async () => {
    await setupDatabaseIntegration();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("forward migration is idempotent", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read192Forward()));
    const column = await pool.request().query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = N'dbo'
        AND TABLE_NAME = N'marketing_blog_idempotency_keys'
        AND COLUMN_NAME = N'actor_integration_identity_id'
    `);
    assert.equal(Boolean(column.recordset[0]), true);
  });

  it("F56 — rollback then forward restores identity idempotency index", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read192Rollback()));
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read192Forward()));
    const index = await pool.request().query(`
      SELECT 1 AS found
      FROM sys.indexes
      WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_identity'
        AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
    `);
    assert.equal(Boolean(index.recordset[0]), true);
  });
});