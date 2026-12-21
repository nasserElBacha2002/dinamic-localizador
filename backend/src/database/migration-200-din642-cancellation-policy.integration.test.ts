/**
 * DIN-642 Fase 3 — migration 200 cancellation policy column and guards.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { getPool } from "./connection";
import { applySqlScriptInTransaction, stripLegacyDatabaseUse } from "./run-migrations";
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

describeEphemeral("migration 200 DIN-642 cancellation policy integration", () => {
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

  it("applies column, JSON check, and rollback safely on empty billing ephemeral database", async () => {
    const pool = getPool();
    const col = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_commercial_promotions', 'cancellation_policy_json') AS col_len;
    `);
    assert.ok(Number(col.recordset[0]?.col_len) > 0);

    const rollback = stripLegacyDatabaseUse(
      readFileSync(
        join(migrationsDir, "rollback/200_billing_commercial_promotion_cancellation_policy_rollback.sql"),
        "utf8",
      ),
    );
    await applySqlScriptInTransaction(pool, rollback);
    const after = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_commercial_promotions', 'cancellation_policy_json') AS col_len;
    `);
    assert.equal(after.recordset[0]?.col_len, null);

    const forward = stripLegacyDatabaseUse(
      readFileSync(join(migrationsDir, "200_billing_commercial_promotion_cancellation_policy.sql"), "utf8"),
    );
    await applySqlScriptInTransaction(pool, forward, {
      registerMigrationName: "200_billing_commercial_promotion_cancellation_policy.sql",
    });
    const restored = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_commercial_promotions', 'cancellation_policy_json') AS col_len;
    `);
    assert.ok(Number(restored.recordset[0]?.col_len) > 0);
  });
});