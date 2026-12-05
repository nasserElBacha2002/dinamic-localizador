/**
 * DIN-590 Fase 3 — migration 190 credentials auth + idempotency.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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

const read190Forward = (): string =>
  readFileSync(join(migrationsDir, "190_marketing_blog_credentials_auth.sql"), "utf8");

const read190Rollback = (): string =>
  readFileSync(
    join(migrationsDir, "rollback", "190_marketing_blog_credentials_auth_rollback.sql"),
    "utf8",
  );

const columnExists = async (table: string, column: string): Promise<boolean> => {
  const result = await getPool()
    .request()
    .input("table", sql.NVarChar(128), table)
    .input("column", sql.NVarChar(128), column)
    .query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = N'dbo'
        AND TABLE_NAME = @table
        AND COLUMN_NAME = @column
    `);
  return Boolean(result.recordset[0]);
};

const tableExists = async (name: string): Promise<boolean> => {
  const result = await getPool()
    .request()
    .input("name", sql.NVarChar(128), name)
    .query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = @name
    `);
  return Boolean(result.recordset[0]);
};

describeDatabaseIntegration("migration 190 marketing blog credentials auth", () => {
  before(async () => {
    await setupDatabaseIntegration();
    assert.equal(await columnExists("marketing_blog_integration_credentials", "key_hash"), true);
    assert.equal(await columnExists("marketing_blog_integration_credentials", "expires_at"), true);
    assert.equal(
      await columnExists("marketing_blog_integration_credentials", "rotated_from_credential_id"),
      true,
    );
    assert.equal(await tableExists("marketing_blog_idempotency_keys"), true);
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("forward migration is idempotent", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read190Forward()));
    assert.equal(await tableExists("marketing_blog_idempotency_keys"), true);
  });

  it("rollback then forward restores idempotency table and credential columns", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read190Rollback()));
    assert.equal(await tableExists("marketing_blog_idempotency_keys"), false);
    assert.equal(await columnExists("marketing_blog_integration_credentials", "key_hash"), false);

    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read190Forward()));
    assert.equal(await tableExists("marketing_blog_idempotency_keys"), true);
    assert.equal(await columnExists("marketing_blog_integration_credentials", "key_hash"), true);
  });

  it("F49 — rollback is blocked when configured credentials exist", async () => {
    const pool = getPool();
    const userIdResult = await pool.request().query(`SELECT TOP 1 id FROM dbo.users WHERE active = 1`);
    const userId = String(userIdResult.recordset[0]?.id);
    await pool
      .request()
      .input("name", sql.NVarChar(120), `m190-${randomUUID().slice(0, 8)}`)
      .input("prefix", sql.NVarChar(16), `m1${randomUUID().slice(0, 4)}`)
      .input("hash", sql.Char(64), "a".repeat(64))
      .input("userId", sql.UniqueIdentifier, userId)
      .input("identityId", sql.UniqueIdentifier, randomUUID())
      .query(`
        INSERT INTO dbo.marketing_blog_integration_credentials (
          name, key_prefix, key_hash, created_by_user_id, integration_identity_id
        )
        VALUES (@name, @prefix, @hash, @userId, @identityId)
      `);

    await assert.rejects(
      () => applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read190Rollback())),
      /50188|configured/i,
    );
  });
});