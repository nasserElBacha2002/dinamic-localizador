/**
 * DIN-465 R2 — incremental migration upgrades on disposable databases.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { describeDatabaseIntegration } from "../test-helpers/integration-test";
import sql from "mssql";
import {
  getAppliedMigrations,
  listMigrationFiles,
  runMigrationsOnPool,
  runMigrationsOnPoolUntil,
} from "./run-migrations";
import {
  createEphemeralIntegrationDatabase,
  destroyEphemeralIntegrationDatabase,
} from "../test-helpers/ephemeral-integration-database";
import { resolveTestSqlProvisionCredentials } from "../test-helpers/test-sql-credentials";
import {
  readPostUpgradeSnapshot,
  seedMigrationCheckpointData,
} from "../test-helpers/din-465-migration-historical-seed";
import { normalizeDecimalString } from "../utils/money-decimal";

const CHECKPOINT_PRE_DIN406 = "158_operational_manager_company_role.sql";
const CHECKPOINT_DIN406 = "169_billing_company_exemptions_immutability_complete.sql";
const CHECKPOINT_DIN463 = "175_commercial_seat_quota.sql";

const tableExists = async (pool: sql.ConnectionPool, table: string): Promise<boolean> => {
  const result = await pool
    .request()
    .input("table", sql.NVarChar(128), table)
    .query(`
      SELECT 1 AS found FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = @table
    `);
  return Boolean(result.recordset[0]);
};

const runUpgradeScenario = async (checkpoint: string) => {
  const credentials = resolveTestSqlProvisionCredentials();
  const handle = await createEphemeralIntegrationDatabase(credentials);
  try {
    const pool = handle.pool;
    const preCheckpointMigrations = await getAppliedMigrations(pool);
    assert.equal(preCheckpointMigrations.size, 0);

    await runMigrationsOnPoolUntil(pool, checkpoint);
    const atCheckpoint = await getAppliedMigrations(pool);
    assert.ok(atCheckpoint.size > 0);
    assert.ok([...atCheckpoint].every((name) => name.localeCompare(checkpoint) <= 0));

    const before = await seedMigrationCheckpointData(pool, checkpoint);
    const beforeEmployees = before.employeeActiveCount;

    await runMigrationsOnPool(pool);
    const applied = await getAppliedMigrations(pool);
    const migrationFiles = listMigrationFiles();
    const latestMigration = migrationFiles[migrationFiles.length - 1]!;
    assert.equal(applied.has(latestMigration), true);
    assert.equal(await tableExists(pool, "billing_plans"), true);
    assert.equal(await tableExists(pool, "commercial_seat_quota_events"), true);

    const after = await readPostUpgradeSnapshot(pool, before);
    assert.equal(after.companyExists, true);
    assert.equal(after.duplicateCompanies, 1);
    assert.equal(after.employeeCount, beforeEmployees);
    if (before.clientId) {
      assert.equal(after.clientCount, 1);
    }
    if (before.operationId) {
      assert.equal(after.operationCount, 1);
    }
    if (before.agreedAmount) {
      assert.ok(after.termsAmount);
      assert.equal(
        normalizeDecimalString(after.termsAmount!),
        normalizeDecimalString(before.agreedAmount),
      );
    }

    await runMigrationsOnPool(pool);
    assert.equal((await getAppliedMigrations(pool)).size, applied.size);
  } finally {
    await destroyEphemeralIntegrationDatabase(handle);
  }
};

describeDatabaseIntegration("DIN-465 commercial migration upgrade paths", () => {
  it("upgrades from pre-DIN-406 checkpoint", async () => {
    await runUpgradeScenario(CHECKPOINT_PRE_DIN406);
  });

  it("upgrades from DIN-406 checkpoint", async () => {
    await runUpgradeScenario(CHECKPOINT_DIN406);
  });

  it("upgrades from DIN-463 checkpoint", async () => {
    await runUpgradeScenario(CHECKPOINT_DIN463);
  });
});