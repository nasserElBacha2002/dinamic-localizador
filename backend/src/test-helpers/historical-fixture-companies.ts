import type { ConnectionPool } from "mssql";
import {
  FIXTURE_COMPANY_NAME_PREFIXES,
  TEST_FIXTURE_PLAN_CODE_PREFIX,
  classifyFixtureCompanyForHistoricalCleanup,
  fixtureCompanyNameSqlPredicate,
  type FixtureCompanyDisposition,
} from "./fixture-company-patterns";

export type HistoricalFixtureCompany = {
  id: string;
  name: string;
  memberEmails: string[];
  invitationEmails: string[];
  patterns: string[];
  disposition: FixtureCompanyDisposition;
};

const splitEmails = (value: unknown): string[] => {
  if (value == null) return [];
  return String(value)
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);
};

const patternsForName = (companyName: string): string[] =>
  FIXTURE_COMPANY_NAME_PREFIXES.filter((prefix) => companyName.startsWith(prefix));

export const listHistoricalFixtureCompanies = async (
  pool: ConnectionPool,
): Promise<HistoricalFixtureCompany[]> => {
  const result = await pool.request().query(`
    SELECT
      c.id,
      c.name,
      (
        SELECT STRING_AGG(u.email, N',')
        FROM user_company_memberships m
        INNER JOIN users u ON u.id = m.user_id
        WHERE m.company_id = c.id
      ) AS member_emails,
      (
        SELECT STRING_AGG(i.email_normalized, N',')
        FROM user_invitations i
        WHERE i.company_id = c.id
      ) AS invitation_emails
    FROM companies c
    WHERE ${fixtureCompanyNameSqlPredicate("c.name")}
    ORDER BY c.name
  `);

  return (result.recordset as Array<Record<string, unknown>>).map((row) => {
    const name = String(row.name ?? "");
    const memberEmails = splitEmails(row.member_emails);
    const invitationEmails = splitEmails(row.invitation_emails);
    return {
      id: String(row.id),
      name,
      memberEmails,
      invitationEmails,
      patterns: patternsForName(name),
      disposition: classifyFixtureCompanyForHistoricalCleanup(name, {
        memberEmails,
        invitationEmails,
      }),
    };
  });
};

export const countCompaniesByFixturePattern = (
  companies: HistoricalFixtureCompany[],
): Array<{ pattern: string; count: number; companies: HistoricalFixtureCompany[] }> =>
  FIXTURE_COMPANY_NAME_PREFIXES.map((pattern) => {
    const matched = companies.filter((company) => company.name.startsWith(pattern));
    return { pattern, count: matched.length, companies: matched };
  }).filter((entry) => entry.count > 0);

export const testFixturePlanCodeLike = `${TEST_FIXTURE_PLAN_CODE_PREFIX}%`;
