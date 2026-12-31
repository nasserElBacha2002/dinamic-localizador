/**
 * DIN-763 — migration 204 marketing attribution column idempotency and rollback.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { getPool } from "./connection";
import {
  applySqlScriptInTransaction,
  getAppliedMigrations,
  stripLegacyDatabaseUse,
} from "./run-migrations";
import { isDatabaseIntegrationEnabled } from "../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../test-helpers/ephemeral-billing-exemption-database";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const MIGRATION_FILE = "204_company_registration_promotion_attribution.sql";

describeEphemeral("migration 204 company registration promotion attribution", () => {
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

  it("applies twice, rolls back and reapplies without perder datos previos", async () => {
    const pool = getPool();
    const col = await pool.request().query(`
      SELECT COL_LENGTH('dbo.company_registration_requests', 'marketing_attribution_json') AS col_len;
    `);
    assert.ok(Number(col.recordset[0]?.col_len) > 0);
    assert.equal((await getAppliedMigrations(pool)).has(MIGRATION_FILE), true);

    const forward = stripLegacyDatabaseUse(
      readFileSync(join(migrationsDir, MIGRATION_FILE), "utf8"),
    );
    await applySqlScriptInTransaction(pool, forward);
    const stillThere = await pool.request().query(`
      SELECT COL_LENGTH('dbo.company_registration_requests', 'marketing_attribution_json') AS col_len;
    `);
    assert.ok(Number(stillThere.recordset[0]?.col_len) > 0);

    const rollback = stripLegacyDatabaseUse(
      readFileSync(
        join(migrationsDir, "rollback/204_company_registration_promotion_attribution_rollback.sql"),
        "utf8",
      ),
    );
    await applySqlScriptInTransaction(pool, rollback);
    const afterRollback = await pool.request().query(`
      SELECT COL_LENGTH('dbo.company_registration_requests', 'marketing_attribution_json') AS col_len;
    `);
    assert.equal(afterRollback.recordset[0]?.col_len, null);
    assert.equal((await getAppliedMigrations(pool)).has(MIGRATION_FILE), false);

    await applySqlScriptInTransaction(pool, forward, { registerMigrationName: MIGRATION_FILE });
    const restored = await pool.request().query(`
      SELECT COL_LENGTH('dbo.company_registration_requests', 'marketing_attribution_json') AS col_len;
    `);
    assert.ok(Number(restored.recordset[0]?.col_len) > 0);
    assert.equal((await getAppliedMigrations(pool)).has(MIGRATION_FILE), true);
  });
});