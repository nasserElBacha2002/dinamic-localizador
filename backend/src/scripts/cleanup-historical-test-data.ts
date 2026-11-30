/**
 * DIN-577 — remove integration-test rows that were written to the dev database
 * before DIN-462 isolated tests onto din_test_<uuid>.
 *
 * Reads backend/.env (DB_*). Dry-run unless --execute is passed.
 * Refuses ephemeral test databases and system databases.
 *
 * From backend/:
 *   npm run cleanup:historical-test-data
 *   npm run cleanup:historical-test-data -- --execute
 *   npm run cleanup:historical-test-data -- --execute --include-permanent-exemption-fixtures
 *
 * --execute against a real database needs a backup and Nasser's approval.
 * --include-permanent-exemption-fixtures disables TR_billing_company_exemptions_immutable
 * for one fixture company at a time and needs Nasser's explicit OK.
 */
import { config } from "dotenv";
import sql from "mssql";
import { closeDatabase, connectDatabase, getPool } from "../database/connection";
import { env } from "../config/env";
import { deleteCompanyCascade } from "../test-helpers/integration-cleanup";
import {
  decidePermanentExemptionCleanup,
  deleteDeletableFixturePermanentExemptions,
  summarizePermanentOpenExemptions,
} from "../test-helpers/historical-permanent-exemption-cleanup";
import {
  assertBillingCompanyExemptionsImmutabilityTriggerEnabled,
  repairBillingCompanyExemptionsImmutabilityTrigger,
} from "../utils/billing/billing-company-exemption-schema";
import {
  countCompaniesByFixturePattern,
  listHistoricalFixtureCompanies,
  testFixturePlanCodeLike,
  type HistoricalFixtureCompany,
} from "../test-helpers/historical-fixture-companies";
import { readSqlServerEndpointIdentity } from "../test-helpers/test-sql-server-guard";
import { assertHistoricalCleanupTargetRefused } from "../test-helpers/test-database-guard";
import { isTestFixtureEmail } from "../test-helpers/fixture-company-patterns";

config();

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const knownArgs = new Set(["--execute", "--include-permanent-exemption-fixtures"]);
const unknownArg = args.find((arg) => !knownArgs.has(arg));
if (unknownArg) {
  console.error(
    `Unknown argument: ${unknownArg}. Dry-run is the default. Pass --execute to delete. --include-permanent-exemption-fixtures is only valid with --execute.`,
  );
  process.exit(1);
}

const execute = args.includes("--execute");
const includePermanentExemptionFixtures = args.includes("--include-permanent-exemption-fixtures");
if (includePermanentExemptionFixtures && !execute) {
  console.error(
    "--include-permanent-exemption-fixtures requires --execute. It temporarily disables TR_billing_company_exemptions_immutable and needs Nasser's explicit OK.",
  );
  process.exit(1);
}

const printTarget = (phase: string, server: string, databaseName: string): void => {
  console.log(`[cleanup-historical-test-data] ${phase} server=${server} database=${databaseName}`);
};

const assertSessionIsDevDatabase = (): void => {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing historical cleanup when NODE_ENV=production.");
  }
  if (process.env.NODE_ENV === "test" || process.env.DINAMIC_TEST_SQL_ACTIVE === "true") {
    throw new Error(
      "Refusing historical cleanup while NODE_ENV=test or an ephemeral test session is active. This script reads backend/.env and targets the explicit dev database.",
    );
  }
  if (process.env.RUN_DB_INTEGRATION_TESTS === "true") {
    throw new Error("Refusing historical cleanup while RUN_DB_INTEGRATION_TESTS=true.");
  }
  assertHistoricalCleanupTargetRefused(env.DB_NAME);
};

const printCompanies = (companies: HistoricalFixtureCompany[]): void => {
  const byPattern = countCompaniesByFixturePattern(companies);
  if (byPattern.length === 0) {
    console.log("[cleanup-historical-test-data] companies matched=0");
    return;
  }
  for (const entry of byPattern) {
    console.log(
      `[cleanup-historical-test-data] pattern=${JSON.stringify(entry.pattern)} count=${entry.count}`,
    );
    for (const company of entry.companies) {
      const flag = company.disposition.suspicious ? " SUSPICIOUS" : "";
      const exemptions =
        company.permanentOpenExemptions > 0
          ? ` permanentOpenExemptions=${company.permanentOpenExemptions}`
          : "";
      console.log(
        `  id=${company.id} name=${JSON.stringify(company.name)}${flag}${exemptions} ${company.disposition.reason}`,
      );
    }
  }
};

type PlanRow = { id: string; planCode: string; referenced: boolean };

const sqlIdList = (ids: string[]): string =>
  ids
    .map((id) => {
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        throw new Error(`Refusing historical cleanup: company id is not a UUID (${id}).`);
      }
      return `CAST('${id}' AS UNIQUEIDENTIFIER)`;
    })
    .join(", ");

const companyStillCounts = (columnSql: string, companiesThatWillBeDeleted: string[]): string =>
  companiesThatWillBeDeleted.length === 0
    ? "1 = 1"
    : `${columnSql} NOT IN (${sqlIdList(companiesThatWillBeDeleted)})`;

const listCommPlans = async (companiesThatWillBeDeleted: string[]): Promise<PlanRow[]> => {
  const pool = getPool();
  const present = await pool.request().query(`
    SELECT OBJECT_ID(N'dbo.billing_plans', N'U') AS plans_id
  `);
  if (!present.recordset[0]?.plans_id) {
    return [];
  }
  const subscriptionStillCounts = companyStillCounts("s.company_id", companiesThatWillBeDeleted);
  const result = await pool
    .request()
    .input("planLike", sql.NVarChar(40), testFixturePlanCodeLike)
    .query(`
      SELECT
        p.id,
        p.plan_code,
        CASE WHEN EXISTS (
          SELECT 1
          FROM dbo.billing_subscriptions s
          WHERE s.billing_plan_id = p.id
            AND ${subscriptionStillCounts}
        ) OR EXISTS (
          SELECT 1
          FROM dbo.billing_subscription_terms t
          INNER JOIN dbo.billing_subscriptions s ON s.id = t.billing_subscription_id
          WHERE t.billing_plan_id = p.id
            AND ${subscriptionStillCounts}
        ) THEN 1 ELSE 0 END AS referenced
      FROM dbo.billing_plans p
      WHERE p.plan_code LIKE @planLike
      ORDER BY p.plan_code
    `);
  return (result.recordset as Array<{ id: string; plan_code: string; referenced: number }>).map(
    (row) => ({
      id: String(row.id),
      planCode: String(row.plan_code),
      referenced: Number(row.referenced) === 1,
    }),
  );
};

type UserRow = { id: string; email: string };

const listOrphanTestUsers = async (companiesThatWillBeDeleted: string[]): Promise<UserRow[]> => {
  const pool = getPool();
  const membershipStillCounts = companyStillCounts("m.company_id", companiesThatWillBeDeleted);
  const invitationStillCounts = companyStillCounts("i.company_id", companiesThatWillBeDeleted);
  const result = await pool.request().query(`
    SELECT u.id, u.email
    FROM users u
    WHERE (
      LOWER(u.email) LIKE N'%@test.local'
      OR LOWER(u.email) LIKE N'%@integration.test'
    )
      AND ISNULL(u.is_platform_admin, 0) = 0
      AND NOT EXISTS (
        SELECT 1
        FROM user_company_memberships m
        WHERE m.user_id = u.id
          AND ${membershipStillCounts}
      )
      AND NOT EXISTS (
        SELECT 1
        FROM user_invitations i
        WHERE (i.email_normalized = LOWER(u.email) OR i.target_user_id = u.id)
          AND ${invitationStillCounts}
      )
    ORDER BY u.email
  `);
  return (result.recordset as Array<{ id: string; email: string }>)
    .filter((row) => isTestFixtureEmail(String(row.email)))
    .map((row) => ({ id: String(row.id), email: String(row.email) }));
};

const deleteOrphanTestUser = async (userId: string): Promise<void> => {
  await getPool().request().input("userId", sql.UniqueIdentifier, userId).query(`
    IF OBJECT_ID(N'dbo.user_password_reset_tokens', N'U') IS NOT NULL
      DELETE FROM user_password_reset_tokens WHERE user_id = @userId;
    IF OBJECT_ID(N'dbo.user_two_factor_recovery_codes', N'U') IS NOT NULL
      DELETE FROM user_two_factor_recovery_codes WHERE user_id = @userId;
    IF OBJECT_ID(N'dbo.user_two_factor_login_challenges', N'U') IS NOT NULL
      DELETE FROM user_two_factor_login_challenges WHERE user_id = @userId;
    IF OBJECT_ID(N'dbo.company_alert_recipients', N'U') IS NOT NULL
      DELETE FROM company_alert_recipients WHERE user_id = @userId;
    IF OBJECT_ID(N'dbo.billing_company_exemptions', N'U') IS NOT NULL
      UPDATE billing_company_exemptions
      SET created_by_user_id = NULL
      WHERE created_by_user_id = @userId
        AND NOT (is_permanent = 1 AND expires_at IS NULL);
    IF COL_LENGTH(N'dbo.companies', N'deactivated_by_user_id') IS NOT NULL
      UPDATE companies SET deactivated_by_user_id = NULL WHERE deactivated_by_user_id = @userId;
    IF COL_LENGTH(N'dbo.companies', N'reactivated_by_user_id') IS NOT NULL
      UPDATE companies SET reactivated_by_user_id = NULL WHERE reactivated_by_user_id = @userId;
    IF OBJECT_ID(N'dbo.user_invitations', N'U') IS NOT NULL
    BEGIN
      UPDATE user_invitations SET invited_by_user_id = NULL WHERE invited_by_user_id = @userId;
      DELETE FROM user_invitations WHERE target_user_id = @userId;
    END;
    DELETE FROM users WHERE id = @userId;
  `);
};

const deleteUnreferencedCommPlan = async (planId: string): Promise<void> => {
  await getPool().request().input("planId", sql.UniqueIdentifier, planId).query(`
    DELETE FROM dbo.billing_plan_prices
    WHERE billing_plan_tier_id IN (
      SELECT id FROM dbo.billing_plan_tiers WHERE billing_plan_id = @planId
    );
    DELETE FROM dbo.billing_plan_tiers WHERE billing_plan_id = @planId;
    DELETE FROM dbo.billing_plans WHERE id = @planId;
  `);
};

const main = async (): Promise<void> => {
  assertSessionIsDevDatabase();
  printTarget("configured", `${env.DB_HOST},${env.DB_PORT}`, env.DB_NAME);
  console.log(
    `[cleanup-historical-test-data] mode=${execute ? "execute" : "dry-run"} (pass --execute to delete; backup and Nasser's approval required on a real database)`,
  );

  await connectDatabase();
  try {
    const identity = await readSqlServerEndpointIdentity(getPool());
    printTarget(
      "connected",
      identity.serverFqdn || identity.serverName,
      identity.connectedDatabase,
    );
    if (identity.connectedDatabase !== env.DB_NAME) {
      throw new Error(
        `Refusing historical cleanup: DB_NAME()=${identity.connectedDatabase} does not match configured DB_NAME=${env.DB_NAME}.`,
      );
    }
    assertHistoricalCleanupTargetRefused(identity.connectedDatabase);

    const companies = await listHistoricalFixtureCompanies(getPool());
    printCompanies(companies);
    const deletable = companies.filter((company) => company.disposition.delete);
    const suspicious = companies.filter((company) => company.disposition.suspicious);
    console.log(
      `[cleanup-historical-test-data] companies total=${companies.length} deletable=${deletable.length} suspicious=${suspicious.length}`,
    );
    const exemptionSummary = summarizePermanentOpenExemptions(
      companies.map((company) => ({
        id: company.id,
        permanentOpenExemptions: company.permanentOpenExemptions,
        deletableFixture: company.disposition.delete,
      })),
    );
    console.log(
      `[cleanup-historical-test-data] companies with permanent exemptions=${exemptionSummary.total} deletableFixtures=${exemptionSummary.deletableFixtures} others=${exemptionSummary.others}`,
    );

    const deletableIds = deletable
      .filter((company) => {
        const decision = decidePermanentExemptionCleanup({
          companyId: company.id,
          deletableFixture: true,
          hasPermanentOpenExemption: company.permanentOpenExemptions > 0,
          includePermanentExemptionFixtures,
        });
        return decision === "cascade" || decision === "delete-exemptions-then-cascade";
      })
      .map((company) => company.id);
    const plansBefore = await listCommPlans(deletableIds);
    const plansDeletable = plansBefore.filter((plan) => !plan.referenced);
    const plansKept = plansBefore.filter((plan) => plan.referenced);
    console.log(
      `[cleanup-historical-test-data] COMM-* plans total=${plansBefore.length} unreferenced=${plansDeletable.length} still-referenced=${plansKept.length}`,
    );
    for (const plan of plansBefore) {
      console.log(
        `  plan id=${plan.id} code=${plan.planCode}${plan.referenced ? " SUSPICIOUS still referenced; not deleted" : ""}`,
      );
    }

    if (!execute) {
      const users = await listOrphanTestUsers(deletableIds);
      console.log(
        `[cleanup-historical-test-data] dry-run @test.local/@integration.test users that would be deleted count=${users.length}`,
      );
      for (const user of users) {
        console.log(`  user id=${user.id} email=${user.email}`);
      }
      console.log("[cleanup-historical-test-data] dry-run complete; no rows deleted");
      return;
    }

    const companyFailures: string[] = [];
    let skippedPermanentExemptions = 0;
    for (const company of deletable) {
      const decision = decidePermanentExemptionCleanup({
        companyId: company.id,
        deletableFixture: true,
        hasPermanentOpenExemption: company.permanentOpenExemptions > 0,
        includePermanentExemptionFixtures,
      });
      if (decision === "skip-permanent-exemption") {
        skippedPermanentExemptions += 1;
        console.log(
          `[cleanup-historical-test-data] skipped permanent exemption id=${company.id} name=${JSON.stringify(company.name)} permanentOpenExemptions=${company.permanentOpenExemptions}`,
        );
        continue;
      }
      if (decision === "refuse-protected" || decision === "refuse-not-fixture") {
        companyFailures.push(`${company.id} ${decision}`);
        console.error(
          `[cleanup-historical-test-data] refused company id=${company.id} name=${JSON.stringify(company.name)} action=${decision}`,
        );
        continue;
      }
      try {
        await deleteHistoricalCompanyInTransaction(company, decision);
        console.log(
          `[cleanup-historical-test-data] deleted company id=${company.id} name=${JSON.stringify(company.name)}`,
        );
      } catch (error) {
        companyFailures.push(`${company.id} ${error instanceof Error ? error.message : String(error)}`);
        console.error(
          `[cleanup-historical-test-data] company delete failed id=${company.id} name=${JSON.stringify(company.name)}`,
          error,
        );
      }
    }
    for (const company of suspicious) {
      console.log(
        `[cleanup-historical-test-data] skipped suspicious company id=${company.id} name=${JSON.stringify(company.name)} reason=${company.disposition.reason}`,
      );
    }

    const users = await listOrphanTestUsers([]);
    console.log(`[cleanup-historical-test-data] orphan test users to delete count=${users.length}`);
    for (const user of users) {
      try {
        await deleteOrphanTestUser(user.id);
        console.log(`[cleanup-historical-test-data] deleted user id=${user.id} email=${user.email}`);
      } catch (error) {
        companyFailures.push(`${user.id} ${error instanceof Error ? error.message : String(error)}`);
        console.error(
          `[cleanup-historical-test-data] user delete failed id=${user.id} email=${user.email}`,
          error,
        );
      }
    }

    const plans = await listCommPlans([]);
    for (const plan of plans) {
      if (plan.referenced) {
        console.log(
          `[cleanup-historical-test-data] skipped COMM plan id=${plan.id} code=${plan.planCode} (still referenced)`,
        );
        continue;
      }
      await deleteUnreferencedCommPlan(plan.id);
      console.log(`[cleanup-historical-test-data] deleted COMM plan id=${plan.id} code=${plan.planCode}`);
    }

    if (includePermanentExemptionFixtures) {
      try {
        await assertBillingCompanyExemptionsImmutabilityTriggerEnabled(getPool());
      } catch (error) {
        console.error(
          "[cleanup-historical-test-data] TR_billing_company_exemptions_immutable was left disabled or missing.",
          error,
        );
        throw error;
      }
    }

    if (companyFailures.length > 0) {
      console.error(
        `[cleanup-historical-test-data] finished with ${companyFailures.length} company error(s).`,
      );
      process.exitCode = 1;
    } else if (
      skippedPermanentExemptions > 0 ||
      suspicious.length > 0 ||
      plans.some((plan) => plan.referenced)
    ) {
      console.error(
        "[cleanup-historical-test-data] finished with rows left in place. Review them before another --execute.",
      );
      process.exitCode = 2;
    }
  } finally {
    await closeDatabase();
  }
};

const deleteHistoricalCompanyInTransaction = async (
  company: HistoricalFixtureCompany,
  decision: "cascade" | "delete-exemptions-then-cascade",
): Promise<void> => {
  const pool = getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    if (decision === "delete-exemptions-then-cascade") {
      const request = () => new sql.Request(transaction);
      await deleteDeletableFixturePermanentExemptions(company.id, {
        disableTrigger: async () => {
          await request().query(`
            DISABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;
          `);
        },
        deleteExemptions: async (companyId) => {
          await request().input("companyId", sql.UniqueIdentifier, companyId).query(`
            DELETE FROM dbo.billing_company_exemptions WHERE company_id = @companyId;
          `);
        },
        enableTrigger: async () => {
          await request().query(`
            ENABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;
          `);
        },
        cascade: async (companyId) => {
          await deleteCompanyCascade(companyId, transaction);
        },
        repairTrigger: async () => {
          await new sql.Request(transaction).query(`
            IF OBJECT_ID(N'dbo.TR_billing_company_exemptions_immutable', N'TR') IS NOT NULL
              ENABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;
          `);
        },
      });
    } else {
      await deleteCompanyCascade(company.id, transaction);
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch(() => undefined);
    throw error;
  } finally {
    await repairBillingCompanyExemptionsImmutabilityTrigger(pool);
  }
};

void main().catch((error: unknown) => {
  console.error("[cleanup-historical-test-data] failed:", error);
  process.exit(1);
});
