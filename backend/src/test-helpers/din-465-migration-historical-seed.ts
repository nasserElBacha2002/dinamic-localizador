/**
 * DIN-465 R3 — representative rows at migration checkpoints (schema-aware inserts only).
 */
import { randomUUID } from "node:crypto";
import sql from "mssql";

export type MigrationHistoricalSnapshot = {
  companyId: string;
  employeeId: string | null;
  clientId: string | null;
  operationId: string | null;
  subscriptionId: string | null;
  agreedAmount: string | null;
  employeeActiveCount: number;
};

const columnExists = async (pool: sql.ConnectionPool, table: string, column: string): Promise<boolean> => {
  const result = await pool
    .request()
    .input("table", sql.NVarChar(128), table)
    .input("column", sql.NVarChar(128), column)
    .query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = @table AND COLUMN_NAME = @column
    `);
  return Boolean(result.recordset[0]);
};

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

export const assertCheckpointDatabaseEmptyExceptMigrations = async (pool: sql.ConnectionPool): Promise<void> => {
  if (!(await tableExists(pool, "companies"))) {
    return;
  }
  const count = await pool.request().query(`SELECT COUNT(*) AS c FROM dbo.companies`);
  const n = Number(count.recordset[0]?.c ?? 0);
  if (n !== 0) {
    throw new Error(`Expected empty companies before historical seed, found ${n}`);
  }
};

export const seedMigrationCheckpointData = async (
  pool: sql.ConnectionPool,
  checkpoint: string,
): Promise<MigrationHistoricalSnapshot> => {
  await assertCheckpointDatabaseEmptyExceptMigrations(pool);

  const companyId = randomUUID();
  await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("name", sql.NVarChar(200), `MigHist ${companyId.slice(0, 8)}`)
    .query(`
      INSERT INTO dbo.companies (id, name, default_timezone, status)
      VALUES (@companyId, @name, N'America/Argentina/Buenos_Aires', N'ACTIVE');
    `);

  let employeeId: string | null = null;
  if (await tableExists(pool, "employees")) {
    employeeId = randomUUID();
    const hasCompanyId = await columnExists(pool, "employees", "company_id");
    const hasEmployeeType = await columnExists(pool, "employees", "employee_type");
    const phone = `+54911${randomUUID().replace(/\D/g, "").slice(0, 8)}`;
    if (hasCompanyId) {
      if (hasEmployeeType) {
        await pool
          .request()
          .input("id", sql.UniqueIdentifier, employeeId)
          .input("companyId", sql.UniqueIdentifier, companyId)
          .input("phone", sql.NVarChar(30), phone)
          .query(`
            INSERT INTO dbo.employees (id, company_id, name, phone_number, employee_type, active)
            VALUES (@id, @companyId, N'Hist employee', @phone, N'fijo', 1);
          `);
      } else {
        await pool
          .request()
          .input("id", sql.UniqueIdentifier, employeeId)
          .input("companyId", sql.UniqueIdentifier, companyId)
          .input("phone", sql.NVarChar(30), phone)
          .query(`
            INSERT INTO dbo.employees (id, company_id, name, phone_number, active)
            VALUES (@id, @companyId, N'Hist employee', @phone, 1);
          `);
      }
    }
  }

  let clientId: string | null = null;
  if (await tableExists(pool, "clients")) {
    clientId = randomUUID();
    const normalized = `mighist-${companyId.slice(0, 8)}`;
    await pool
      .request()
      .input("id", sql.UniqueIdentifier, clientId)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("name", sql.NVarChar(255), `Cliente ${normalized}`)
      .input("normalized", sql.NVarChar(255), normalized)
      .query(`
        INSERT INTO dbo.clients (id, company_id, name, normalized_name, is_active)
        VALUES (@id, @companyId, @name, @normalized, 1);
      `);
  }

  let operationId: string | null = null;
  if (await tableExists(pool, "operations") && employeeId) {
    operationId = randomUUID();
    const hasClient = (await columnExists(pool, "operations", "client_id")) && clientId;
    if (hasClient) {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, operationId)
        .input("companyId", sql.UniqueIdentifier, companyId)
        .input("clientId", sql.UniqueIdentifier, clientId)
        .input("name", sql.NVarChar(200), "Op histórica")
        .query(`
          INSERT INTO dbo.operations (id, company_id, client_id, name, status)
          VALUES (@id, @companyId, @clientId, @name, N'ACTIVE');
        `);
    } else {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, operationId)
        .input("companyId", sql.UniqueIdentifier, companyId)
        .input("name", sql.NVarChar(200), "Op histórica")
        .query(`
          INSERT INTO dbo.operations (id, company_id, name, status)
          VALUES (@id, @companyId, @name, N'ACTIVE');
        `);
    }
  }

  let subscriptionId: string | null = null;
  let agreedAmount: string | null = null;
  const billingReady =
    checkpoint.localeCompare("169_billing_company_exemptions_immutability_complete.sql") >= 0 &&
    (await tableExists(pool, "billing_subscriptions")) &&
    (await tableExists(pool, "billing_subscription_terms")) &&
    (await tableExists(pool, "billing_plans"));

  if (billingReady) {
    const planId = randomUUID();
    await pool
      .request()
      .input("planId", sql.UniqueIdentifier, planId)
      .input("code", sql.NVarChar(64), `MH${companyId.slice(0, 6)}`)
      .query(`
        INSERT INTO dbo.billing_plans (id, plan_code, display_name, plan_kind, is_active)
        VALUES (@planId, @code, N'Hist plan', N'CUSTOM', 1);
      `);
    subscriptionId = randomUUID();
    agreedAmount = "250.000000";
    await pool
      .request()
      .input("subId", sql.UniqueIdentifier, subscriptionId)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("planId", sql.UniqueIdentifier, planId)
      .query(`
        INSERT INTO dbo.billing_subscriptions (
          id, company_id, billing_plan_id, subscription_status, effective_from
        )
        VALUES (@subId, @companyId, @planId, N'ACTIVE', '2026-01-01T00:00:00.000Z');
      `);
    await pool
      .request()
      .input("subId", sql.UniqueIdentifier, subscriptionId)
      .input("amount", sql.NVarChar(32), agreedAmount)
      .query(`
        INSERT INTO dbo.billing_subscription_terms (
          id, billing_subscription_id, agreed_amount, currency, billing_period,
          price_kind, seat_min, seat_max, effective_from
        )
        VALUES (NEWID(), @subId, @amount, N'USD', N'MONTHLY', N'REGULAR', 1, 25, '2026-01-01T00:00:00.000Z');
      `);
  }

  const employeeCount = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .query(`
      SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND active = 1
    `);

  return {
    companyId,
    employeeId,
    clientId,
    operationId,
    subscriptionId,
    agreedAmount,
    employeeActiveCount: Number(employeeCount.recordset[0]?.c ?? 0),
  };
};

export const readPostUpgradeSnapshot = async (
  pool: sql.ConnectionPool,
  before: MigrationHistoricalSnapshot,
): Promise<{
  companyExists: boolean;
  employeeCount: number;
  clientCount: number;
  operationCount: number;
  termsAmount: string | null;
  duplicateCompanies: number;
}> => {
  const company = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, before.companyId)
    .query(`SELECT id FROM dbo.companies WHERE id = @companyId`);
  const employeeCount = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, before.companyId)
    .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId`);
  let clientCount = 0;
  if (await tableExists(pool, "clients")) {
    const clients = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, before.companyId)
      .query(`SELECT COUNT(*) AS c FROM dbo.clients WHERE company_id = @companyId`);
    clientCount = Number(clients.recordset[0]?.c ?? 0);
  }
  let operationCount = 0;
  if (await tableExists(pool, "operations")) {
    const ops = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, before.companyId)
      .query(`SELECT COUNT(*) AS c FROM dbo.operations WHERE company_id = @companyId`);
    operationCount = Number(ops.recordset[0]?.c ?? 0);
  }
  let termsAmount: string | null = null;
  if (before.subscriptionId) {
    const terms = await pool
      .request()
      .input("subId", sql.UniqueIdentifier, before.subscriptionId)
      .query(`
        SELECT TOP 1 agreed_amount AS amount
        FROM dbo.billing_subscription_terms
        WHERE billing_subscription_id = @subId
        ORDER BY effective_from DESC
      `);
    termsAmount = terms.recordset[0]?.amount != null ? String(terms.recordset[0].amount) : null;
  }
  const dupes = await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, before.companyId)
    .query(`SELECT COUNT(*) AS c FROM dbo.companies WHERE id = @companyId`);

  return {
    companyExists: Boolean(company.recordset[0]),
    employeeCount: Number(employeeCount.recordset[0]?.c ?? 0),
    clientCount,
    operationCount,
    termsAmount,
    duplicateCompanies: Number(dupes.recordset[0]?.c ?? 0),
  };
};