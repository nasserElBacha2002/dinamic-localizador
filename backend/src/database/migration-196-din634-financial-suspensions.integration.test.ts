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
import { assertEphemeralBillingDatabaseName } from "../test-helpers/ephemeral-database-names";
import { applySqlScriptInTransaction, getAppliedMigrations } from "./run-migrations";

const integrationDbEnabled = process.env.DINAMIC_TEST_SQL_ACTIVE === "true";
const ephemeralBillingDdlAllowed = process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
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

const assertFinancialTestDatabaseContext = async (): Promise<void> => {
  assertIntegrationDdlAllowed();
  const databaseName = String(
    (await getPool().request().query(`SELECT DB_NAME() AS database_name`)).recordset[0]
      ?.database_name ?? "",
  );
  assertEphemeralBillingDatabaseName(databaseName);
  assert.notEqual(databaseName.toLowerCase(), "dinamic_attendance");
};

describeDatabaseIntegration("migration 196 DIN-634 financial suspensions", () => {
  before(async () => {
    await setupDatabaseIntegration();
    await assertFinancialTestDatabaseContext();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("applies migration 196 and extends notification kinds", async () => {
    const applied = await getAppliedMigrations();
    if (!applied.includes(MIGRATION_195)) {
      await applySqlScriptInTransaction(readMigration("195_billing_financial_notification_deliveries.sql"));
    }
    if (!applied.includes(MIGRATION_196)) {
      await applySqlScriptInTransaction(readMigration(MIGRATION_196));
    }

    const tables = await getPool().request().query(`
      SELECT name FROM sys.tables
      WHERE name IN (
        N'billing_financial_suspensions',
        N'billing_financial_suspension_obligations',
        N'billing_financial_suspension_worker_cursors'
      );
    `);
    assert.equal(tables.recordset.length, 3);

    const kinds = await getPool().request().query(`
      SELECT cc.definition
      FROM sys.check_constraints cc
      WHERE cc.name = N'CK_bfnd_notification_kind';
    `);
    const definition = String(kinds.recordset[0]?.definition ?? "");
    assert.match(definition, /SUSPENSION_APPLIED/);
    assert.match(definition, /SUSPENSION_PROXIMITY/);
    assert.match(definition, /SUSPENSION_RESOLVED/);
  });
});