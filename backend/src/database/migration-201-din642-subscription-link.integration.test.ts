/**
 * DIN-642 Fase 4 — migration 201 subscription link column, trigger, and safe rollback.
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

describeEphemeral("migration 201 DIN-642 subscription link integration", () => {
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

  it("exposes billing_subscription_id, trigger, and rolls back safely without data links", async () => {
    const pool = getPool();
    const col = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_commercial_promotion_adhesions', 'billing_subscription_id') AS col_len;
    `);
    assert.ok(Number(col.recordset[0]?.col_len) > 0);

    const trigger = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.tr_bcpa_subscription_company_guard', N'TR') AS trigger_id;
    `);
    assert.ok(trigger.recordset[0]?.trigger_id != null);

    const rollback = stripLegacyDatabaseUse(
      readFileSync(
        join(
          migrationsDir,
          "rollback/201_billing_commercial_promotion_subscription_link_rollback.sql",
        ),
        "utf8",
      ),
    );
    await applySqlScriptInTransaction(pool, rollback);
    const after = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_commercial_promotion_adhesions', 'billing_subscription_id') AS col_len;
    `);
    assert.equal(after.recordset[0]?.col_len, null);

    const forward = stripLegacyDatabaseUse(
      readFileSync(join(migrationsDir, "201_billing_commercial_promotion_subscription_link.sql"), "utf8"),
    );
    await applySqlScriptInTransaction(pool, forward, {
      registerMigrationName: "201_billing_commercial_promotion_subscription_link.sql",
    });
    const restored = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_commercial_promotion_adhesions', 'billing_subscription_id') AS col_len;
    `);
    assert.ok(Number(restored.recordset[0]?.col_len) > 0);
  });
});