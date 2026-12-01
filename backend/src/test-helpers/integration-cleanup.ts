import { getPool } from "../database/connection";
import {
  deleteCompanyCascade,
  deleteEmployeeCascade,
  deleteOperationCascade,
} from "./integration-entity-cascade";
import { fixtureCompanyNameSqlPredicate } from "./fixture-company-patterns";
import { removeEphemeralFixturePermanentExemptions } from "./historical-permanent-exemption-cleanup";

export { deleteCompanyCascade, deleteEmployeeCascade, deleteOperationCascade };

export type FixtureCompanyRow = { id: string; name: string };

export const listFixtureCompaniesByPrefix = async (): Promise<FixtureCompanyRow[]> => {
  const result = await getPool().request().query(`
    SELECT c.id, c.name
    FROM companies c
    WHERE ${fixtureCompanyNameSqlPredicate("c.name")}
    ORDER BY c.name
  `);
  return (result.recordset as Array<{ id: string; name: string }>).map((row) => ({
    id: String(row.id),
    name: String(row.name),
  }));
};

/** Deletes every company whose name matches a sweep prefix. For the ephemeral test database. */
export const sweepFixtureCompaniesByPrefix = async (): Promise<FixtureCompanyRow[]> => {
  const rows = await listFixtureCompaniesByPrefix();
  await removeEphemeralFixturePermanentExemptions(rows.map((row) => row.id));
  for (const row of rows) {
    await deleteCompanyCascade(row.id);
  }
  return rows;
};

export const assertNoFixtureCompaniesRemain = async (): Promise<void> => {
  const rows = await listFixtureCompaniesByPrefix();
  if (rows.length === 0) {
    return;
  }
  const sample = rows
    .slice(0, 20)
    .map((row) => `${row.name} (${row.id})`)
    .join("; ");
  throw new Error(
    `Fixture companies still present after integration tests (${rows.length}): ${sample}`,
  );
};

export interface IntegrationFixtureTracker {
  trackOperation: (companyId: string, operationId: string) => void;
  trackEmployee: (companyId: string, employeeId: string) => void;
  trackCompany: (companyId: string) => void;
  untrackCompany: (companyId: string) => void;
  cleanup: () => Promise<void>;
}

/** Tracks fixture IDs created during a suite and deletes them in reverse dependency order. */
export const createIntegrationFixtureTracker = (): IntegrationFixtureTracker => {
  const operations: Array<{ companyId: string; operationId: string }> = [];
  const employees: Array<{ companyId: string; employeeId: string }> = [];
  const companies: string[] = [];

  return {
    trackOperation: (companyId, operationId) => {
      operations.push({ companyId, operationId });
    },
    trackEmployee: (companyId, employeeId) => {
      employees.push({ companyId, employeeId });
    },
    trackCompany: (companyId) => {
      companies.push(companyId);
    },
    untrackCompany: (companyId) => {
      const index = companies.lastIndexOf(companyId);
      if (index >= 0) {
        companies.splice(index, 1);
      }
    },
    cleanup: async () => {
      for (const { companyId, operationId } of [...operations].reverse()) {
        await deleteOperationCascade(companyId, operationId);
      }
      operations.length = 0;

      for (const { companyId, employeeId } of [...employees].reverse()) {
        await deleteEmployeeCascade(companyId, employeeId);
      }
      employees.length = 0;

      const companyIds = [...companies].reverse();
      if (companyIds.length > 0) {
        await removeEphemeralFixturePermanentExemptions(companyIds);
      }
      for (const companyId of companyIds) {
        await deleteCompanyCascade(companyId);
      }
      companies.length = 0;
    },
  };
};
