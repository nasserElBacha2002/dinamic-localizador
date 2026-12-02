import sql from "mssql";
import { getPool } from "../database/connection";
import { isProtectedStrategicCompanyId } from "../utils/billing/protected-company-exemption";
import {
  assertBillingCompanyExemptionsImmutabilityTriggerEnabled,
  repairBillingCompanyExemptionsImmutabilityTrigger,
} from "../utils/billing/billing-company-exemption-schema";
import { readSqlServerEndpointIdentity } from "./test-sql-server-guard";
import { isAllowedEphemeralTestDatabaseName } from "./test-database-guard";

export type PermanentExemptionCleanupAction =
  | "cascade"
  | "skip-permanent-exemption"
  | "delete-exemptions-then-cascade"
  | "refuse-protected"
  | "refuse-not-fixture";

export const decidePermanentExemptionCleanup = (input: {
  companyId: string;
  deletableFixture: boolean;
  hasPermanentOpenExemption: boolean;
  includePermanentExemptionFixtures: boolean;
}): PermanentExemptionCleanupAction => {
  if (isProtectedStrategicCompanyId(input.companyId)) {
    return "refuse-protected";
  }
  if (!input.deletableFixture) {
    return "refuse-not-fixture";
  }
  if (!input.hasPermanentOpenExemption) {
    return "cascade";
  }
  if (!input.includePermanentExemptionFixtures) {
    return "skip-permanent-exemption";
  }
  return "delete-exemptions-then-cascade";
};

export type PermanentExemptionCleanupSteps = {
  disableTrigger: () => Promise<void>;
  deleteExemptions: (companyId: string) => Promise<void>;
  enableTrigger: () => Promise<void>;
  cascade: (companyId: string) => Promise<void>;
  repairTrigger: () => Promise<void>;
};

/**
 * Disables the immutability trigger only long enough to delete one fixture
 * company's exemption rows, then cascades. The trigger is re-enabled in finally
 * even when a later step throws. Protected company ids are refused before any step.
 */
export const deleteDeletableFixturePermanentExemptions = async (
  companyId: string,
  steps: PermanentExemptionCleanupSteps,
): Promise<void> => {
  if (isProtectedStrategicCompanyId(companyId)) {
    throw new Error(
      `Refusing to touch exemptions of protected strategic company ${companyId}.`,
    );
  }
  try {
    await steps.disableTrigger();
    await steps.deleteExemptions(companyId);
    await steps.enableTrigger();
    await steps.cascade(companyId);
  } finally {
    await steps.repairTrigger();
  }
};

const enableImmutabilityTriggerSql = `
  IF OBJECT_ID(N'dbo.TR_billing_company_exemptions_immutable', N'TR') IS NOT NULL
    ENABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;
`;

/**
 * Removes open permanent exemptions for fixture companies on the ephemeral test
 * database only, then re-enables the immutability trigger. Refuses protected
 * companies and any non-ephemeral database.
 */
export const removeEphemeralFixturePermanentExemptions = async (
  companyIds: readonly string[],
): Promise<void> => {
  if (companyIds.length === 0) {
    return;
  }
  const pool = getPool();
  const identity = await readSqlServerEndpointIdentity(pool);
  if (!isAllowedEphemeralTestDatabaseName(identity.connectedDatabase)) {
    throw new Error(
      `Refusing to remove permanent exemptions outside an ephemeral test database (DB_NAME()=${identity.connectedDatabase}).`,
    );
  }
  for (const companyId of companyIds) {
    if (isProtectedStrategicCompanyId(companyId)) {
      throw new Error(`Refusing to touch exemptions of protected strategic company ${companyId}.`);
    }
    const existing = await pool.request().input("companyId", sql.UniqueIdentifier, companyId).query(`
      SELECT COUNT(*) AS c
      FROM dbo.billing_company_exemptions
      WHERE company_id = @companyId
        AND is_permanent = 1
        AND expires_at IS NULL
    `);
    if (Number(existing.recordset[0]?.c ?? 0) === 0) {
      continue;
    }
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      await deleteDeletableFixturePermanentExemptions(companyId, {
        disableTrigger: async () => {
          await new sql.Request(transaction).query(`
            DISABLE TRIGGER TR_billing_company_exemptions_immutable ON dbo.billing_company_exemptions;
          `);
        },
        deleteExemptions: async (id) => {
          await new sql.Request(transaction).input("companyId", sql.UniqueIdentifier, id).query(`
            IF OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations', N'U') IS NOT NULL
              DELETE FROM dbo.billing_company_permanent_exemption_revocations WHERE company_id = @companyId;
            DELETE FROM dbo.billing_company_exemptions WHERE company_id = @companyId;
          `);
        },
        enableTrigger: async () => {
          await new sql.Request(transaction).query(enableImmutabilityTriggerSql);
        },
        cascade: async () => {
          // Company rows are removed by the suite sweep after exemptions are gone.
        },
        repairTrigger: async () => {
          await new sql.Request(transaction).query(enableImmutabilityTriggerSql);
        },
      });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback().catch(() => undefined);
      throw error;
    } finally {
      await repairBillingCompanyExemptionsImmutabilityTrigger(pool);
    }
  }
  await assertBillingCompanyExemptionsImmutabilityTriggerEnabled(pool);
};

export const summarizePermanentOpenExemptions = (
  companies: ReadonlyArray<{
    id: string;
    permanentOpenExemptions: number;
    deletableFixture: boolean;
  }>,
): { total: number; deletableFixtures: number; others: number } => {
  const withRows = companies.filter((company) => company.permanentOpenExemptions > 0);
  const deletableFixtures = withRows.filter(
    (company) => company.deletableFixture && !isProtectedStrategicCompanyId(company.id),
  ).length;
  return {
    total: withRows.length,
    deletableFixtures,
    others: withRows.length - deletableFixtures,
  };
};
