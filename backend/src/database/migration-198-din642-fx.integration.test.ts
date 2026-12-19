/**
 * DIN-642 Fase 2 — migration 198 FX quotes and obligation settlement columns.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "./connection";
import { applySqlScriptInTransaction, stripLegacyDatabaseUse } from "./run-migrations";
import { isDatabaseIntegrationEnabled } from "../test-helpers/integration-test";
import { assertIntegrationDdlAllowed } from "../test-helpers/integration-test-sql-guard";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../test-helpers/ephemeral-billing-exemption-database";
import { assertEphemeralBillingDatabaseName } from "../test-helpers/ephemeral-database-names";

const integrationDbEnabled = isDatabaseIntegrationEnabled();
const ephemeralBillingDdlAllowed = process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const ephemeralEnabled = integrationDbEnabled && ephemeralBillingDdlAllowed;
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

describeEphemeral("migration 198 DIN-642 FX integration", () => {
  let handle: EphemeralBillingExemptionHandle;

  before(async () => {
    handle = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(handle);
  });

  after(async () => {
    if (handle) {
      await destroyEphemeralBillingExemptionDatabase(handle);
    }
  });

  it("applies and rolls back 198 leaving obligations contract-only after rollback", async () => {
    const pool = getPool();
    const databaseName = String(
      (await pool.request().query(`SELECT DB_NAME() AS database_name`)).recordset[0]?.database_name ?? "",
    );
    assertIntegrationDdlAllowed();
    assertEphemeralBillingDatabaseName(databaseName);

    const forward = stripLegacyDatabaseUse(
      readFileSync(join(migrationsDir, "198_billing_fx_quotes_and_obligation_settlement.sql"), "utf8"),
    );
    await applySqlScriptInTransaction(pool, forward);

    const table = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.billing_fx_quotes', N'U') AS fx_table_id;
    `);
    assert.ok(table.recordset[0]?.fx_table_id);

    const rollback = stripLegacyDatabaseUse(
      readFileSync(
        join(migrationsDir, "rollback/198_billing_fx_quotes_and_obligation_settlement_rollback.sql"),
        "utf8",
      ),
    );
    await applySqlScriptInTransaction(pool, rollback);

    const cols = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_financial_obligations', 'settlement_agreed_amount') AS settlement_col;
    `);
    assert.equal(cols.recordset[0]?.settlement_col, null);

    // Re-apply forward so later suites on the same ephemeral DB keep 198.
    await applySqlScriptInTransaction(pool, forward);
  });

  it("rejects non-positive FX rates", async () => {
    const pool = getPool();
    const userId = "00000000-0000-0000-0000-000000000099";
    await pool
      .request()
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE id = @userId)
        BEGIN
          INSERT INTO dbo.users (id, email, password_hash, name, role, status)
          VALUES (@userId, N'fx198@test.local', N'hash', N'FX198', N'PLATFORM_ADMIN', N'ACTIVE');
        END
      `);
    await assert.rejects(async () => {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, randomUUID())
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.billing_fx_quotes (id, from_currency, to_currency, rate, source, effective_at, created_by_user_id)
          VALUES (@id, 'USD', 'ARS', 0, N'ADMIN_REGISTERED', SYSUTCDATETIME(), @userId);
        `);
    });
  });
});