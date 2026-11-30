/**
 * DIN-462 — read-only report of likely integration-test rows (no DELETE).
 */
import { env } from "../config/env";
import { connectDatabase, closeDatabase, getPool } from "../database/connection";
import {
  countCompaniesByFixturePattern,
  listHistoricalFixtureCompanies,
  testFixturePlanCodeLike,
} from "../test-helpers/historical-fixture-companies";
import { readSqlServerEndpointIdentity } from "../test-helpers/test-sql-server-guard";
import { assertHistoricalCleanupTargetRefused } from "../test-helpers/test-database-guard";

const main = async (): Promise<void> => {
  if (process.env.DINAMIC_TEST_SQL_ACTIVE === "true") {
    throw new Error("Refusing historical audit on ephemeral test session.");
  }

  await connectDatabase();
  const pool = getPool();
  const identity = await readSqlServerEndpointIdentity(pool);
  console.log(
    `[audit-historical-test-data] server=${identity.serverFqdn || identity.serverName} database=${identity.connectedDatabase}`,
  );
  if (identity.connectedDatabase !== env.DB_NAME) {
    throw new Error(
      `Refusing historical audit: DB_NAME()=${identity.connectedDatabase} does not match configured DB_NAME=${env.DB_NAME}.`,
    );
  }
  assertHistoricalCleanupTargetRefused(identity.connectedDatabase);

  const fixtureCompanies = await listHistoricalFixtureCompanies(pool);
  for (const entry of countCompaniesByFixturePattern(fixtureCompanies)) {
    console.log(
      `\n[audit-historical-test-data] pattern=${JSON.stringify(entry.pattern)} count=${entry.count}`,
    );
    for (const company of entry.companies) {
      console.log(
        JSON.stringify({
          id: company.id,
          name: company.name,
          suspicious: company.disposition.suspicious,
          reason: company.disposition.reason,
        }),
      );
    }
  }

  const plans = await pool.request().query(`
    SELECT OBJECT_ID(N'dbo.billing_plans', N'U') AS plans_id
  `);
  if (plans.recordset[0]?.plans_id) {
    const commPlans = await pool.request().query(`
      SELECT id, plan_code, created_at
      FROM dbo.billing_plans
      WHERE plan_code LIKE N'${testFixturePlanCodeLike.replace(/'/g, "''")}'
      ORDER BY created_at DESC
    `);
    console.log(`\n[audit-historical-test-data] comm_plans count=${commPlans.recordset.length}`);
    for (const row of commPlans.recordset) {
      console.log(JSON.stringify(row));
    }
  }

  const queries = [
    {
      label: "users_integration_emails",
      sql: `
        SELECT TOP 200 id, email, created_at
        FROM users
        WHERE email LIKE '%@integration.test' OR email LIKE '%@test.local'
        ORDER BY created_at DESC
      `,
    },
    {
      label: "employees_integration_names",
      sql: `
        SELECT TOP 200 id, company_id, name, created_at
        FROM employees
        WHERE name LIKE N'% Integration' OR name LIKE N'Emp %' OR name LIKE N'CI Test%'
        ORDER BY created_at DESC
      `,
    },
    {
      label: "companies_integration_names",
      sql: `
        SELECT TOP 200 id, name, created_at
        FROM companies
        WHERE name LIKE N'Integration Test Co%'
           OR name LIKE N'Billing Policy Co %'
           OR name LIKE N'Billing Sub Co %'
           OR name LIKE N'Seat Quota Co %'
           OR name LIKE N'Exemption Repo Co %'
           OR name LIKE N'Cat Co A %'
           OR name LIKE N'Cat Co B %'
           OR name LIKE N'Default LZ Co %'
           OR name LIKE N'Zones Corr %'
           OR name LIKE N'LZ Conc A %'
           OR name LIKE N'LZ Conc B %'
           OR name LIKE N'Backfill Co %'
           OR name = N'Isolation Test Co'
        ORDER BY created_at DESC
      `,
    },
  ];

  for (const query of queries) {
    const result = await pool.request().query(query.sql);
    console.log(`\n[audit-historical-test-data] ${query.label} count=${result.recordset.length}`);
    for (const row of result.recordset) {
      console.log(JSON.stringify(row));
    }
  }

  await closeDatabase();
};

void main().catch((error: unknown) => {
  console.error("audit-historical-test-data-candidates failed:", error);
  process.exit(1);
});