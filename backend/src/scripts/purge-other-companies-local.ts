/**
 * Purge every company except Dinamic Systems (empresa matriz).
 *
 * Usage (backend/):
 *   npx tsx src/scripts/purge-other-companies-local.ts --dry-run
 *   npx tsx src/scripts/purge-other-companies-local.ts --confirm
 */
import { config } from "dotenv";
import sql from "mssql";
import { closeDatabase, connectDatabase, getPool } from "../database/connection";
import {
  deleteCompanyCascade,
  deleteOperationCascade,
} from "../test-helpers/integration-cleanup";
import { repairBillingCompanyExemptionsImmutabilityTrigger } from "../utils/billing/billing-company-exemption-schema";
import { env } from "../config/env";
import { assertHistoricalCleanupTargetRefused } from "../test-helpers/test-database-guard";
import { readSqlServerEndpointIdentity } from "../test-helpers/test-sql-server-guard";

config();

/** Dinamic Systems — empresa matriz (protected exemption; must remain). */
const DINAMIC_SYSTEMS_COMPANY_ID = "59D5FF94-6614-419A-9C9D-485383CDE043";
const DINAMIC_SYSTEMS_NAME = "Dinamic Systems";

const dryRun = process.argv.includes("--dry-run");
const confirm = process.argv.includes("--confirm");

const clearCompanyFkBlockers = async (companyId: string, transaction: sql.Transaction): Promise<void> => {
  const request = () => new sql.Request(transaction).input("companyId", sql.UniqueIdentifier, companyId);
  await request().query(`
    IF OBJECT_ID(N'dbo.user_invitations', N'U') IS NOT NULL
    BEGIN
      IF COL_LENGTH(N'dbo.user_invitations', N'linked_employee_id') IS NOT NULL
        UPDATE user_invitations SET linked_employee_id = NULL WHERE company_id = @companyId;
    END;

    IF OBJECT_ID(N'dbo.user_invitations', N'U') IS NOT NULL
      DELETE FROM user_invitations WHERE company_id = @companyId;

    IF OBJECT_ID(N'dbo.company_daily_attendance_report_deliveries', N'U') IS NOT NULL
      DELETE FROM company_daily_attendance_report_deliveries WHERE company_id = @companyId;

    IF OBJECT_ID(N'dbo.company_daily_attendance_report_runs', N'U') IS NOT NULL
      DELETE FROM company_daily_attendance_report_runs WHERE company_id = @companyId;

    IF OBJECT_ID(N'dbo.company_location_types', N'U') IS NOT NULL
      DELETE FROM company_location_types WHERE company_id = @companyId;

    IF OBJECT_ID(N'dbo.company_shift_templates', N'U') IS NOT NULL
      DELETE FROM company_shift_templates WHERE company_id = @companyId;

    UPDATE operational_locations SET client_id = NULL WHERE company_id = @companyId;
    DELETE FROM employee_clients WHERE company_id = @companyId;
    DELETE FROM clients WHERE company_id = @companyId;

  `);
};

const deleteOtherCompany = async (companyId: string): Promise<void> => {
  const pool = getPool();
  await pool.request().input("companyId", sql.UniqueIdentifier, companyId).query(`
    IF OBJECT_ID(N'dbo.attendance_reviews', N'U') IS NOT NULL
      DELETE FROM attendance_reviews WHERE company_id = @companyId;
    DELETE FROM attendance_records WHERE company_id = @companyId;
    DELETE FROM employee_workdays WHERE company_id = @companyId;
    DELETE FROM operation_workdays WHERE company_id = @companyId;
  `);

  const operations = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .query(`SELECT id FROM scheduled_operations WHERE company_id = @companyId`);
  for (const row of operations.recordset as Array<{ id: string }>) {
    await deleteOperationCascade(companyId, String(row.id));
  }

  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  const request = () => new sql.Request(transaction);
  try {
    await clearCompanyFkBlockers(companyId, transaction);
    const permanent = await request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS c FROM billing_company_exemptions
        WHERE company_id = @companyId AND is_permanent = 1 AND expires_at IS NULL
      `);
    const hasPermanent = Number(permanent.recordset[0]?.c ?? 0) > 0;
    if (hasPermanent) {
      try {
        await request().query(
          "DISABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;",
        );
        await request()
          .input("companyId", sql.UniqueIdentifier, companyId)
          .query("DELETE FROM billing_company_exemptions WHERE company_id = @companyId");
        await request().query(
          "ENABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;",
        );
      } finally {
        await request().query(`
          IF OBJECT_ID(N'dbo.TR_billing_company_exemptions_immutable', N'TR') IS NOT NULL
            ENABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;
        `);
      }
      await deleteCompanyCascade(companyId, transaction);
    } else {
      await deleteCompanyCascade(companyId, transaction);
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

const main = async (): Promise<void> => {
  if (!dryRun && !confirm) {
    console.error("Use --dry-run or --confirm");
    process.exitCode = 1;
    return;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing purge when NODE_ENV=production.");
  }
  assertHistoricalCleanupTargetRefused(env.DB_NAME);

  await connectDatabase();
  const pool = getPool();

  try {
    const identity = await readSqlServerEndpointIdentity(pool);
    if (identity.connectedDatabase !== env.DB_NAME) {
      throw new Error(
        `Database mismatch: connected=${identity.connectedDatabase} configured=${env.DB_NAME}`,
      );
    }
    console.log(`[purge-other-companies-local] database=${identity.connectedDatabase}`);

    const dinamic = await pool
      .request()
      .input("id", sql.UniqueIdentifier, DINAMIC_SYSTEMS_COMPANY_ID)
      .query(`SELECT CAST(id AS nvarchar(36)) AS id, name FROM companies WHERE id = @id`);

    if (!dinamic.recordset[0]) {
      throw new Error(`Company not found: ${DINAMIC_SYSTEMS_COMPANY_ID}`);
    }
    if (dinamic.recordset[0].name !== DINAMIC_SYSTEMS_NAME) {
      throw new Error(
        `Refusing purge: expected name ${JSON.stringify(DINAMIC_SYSTEMS_NAME)}, got ${JSON.stringify(dinamic.recordset[0].name)}`,
      );
    }

    console.log("Keeping:", dinamic.recordset[0]);

    const others = await pool
      .request()
      .input("id", sql.UniqueIdentifier, DINAMIC_SYSTEMS_COMPANY_ID)
      .query(`
        SELECT CAST(id AS nvarchar(36)) AS id, name
        FROM companies
        WHERE id <> @id
        ORDER BY name
      `);

    console.log(`Other companies (${others.recordset.length}):`);
    for (const row of others.recordset as Array<{ id: string; name: string }>) {
      console.log(`  ${row.name} | ${row.id}`);
    }

    if (dryRun) {
      console.log("DRY RUN — no changes");
      return;
    }

    const failures: string[] = [];
    for (const row of others.recordset as Array<{ id: string; name: string }>) {
      try {
        console.log(`Deleting ${row.name} (${row.id})…`);
        await deleteOtherCompany(row.id);
      } catch (error) {
        failures.push(`${row.name}: ${error instanceof Error ? error.message : String(error)}`);
        console.error(`Failed ${row.name}`, error);
      }
    }

    await pool.request().input("keepId", sql.UniqueIdentifier, DINAMIC_SYSTEMS_COMPANY_ID).query(`
      IF OBJECT_ID(N'dbo.company_registration_requests', N'U') IS NOT NULL
        DELETE FROM company_registration_requests
        WHERE company_id IS NULL OR company_id <> @keepId;
    `);

    const remaining = await pool.request().query(`
      SELECT CAST(id AS nvarchar(36)) AS id, name FROM companies ORDER BY name
    `);
    console.log("Companies after purge:", remaining.recordset);
    if (failures.length > 0) {
      throw new Error(`Failed deletions: ${failures.join("; ")}`);
    }
    await repairBillingCompanyExemptionsImmutabilityTrigger(pool);
  } finally {
    await closeDatabase();
  }
};

main().catch(async (error) => {
  console.error(error);
  try {
    await closeDatabase();
  } catch {
    // ignore
  }
  process.exit(1);
});