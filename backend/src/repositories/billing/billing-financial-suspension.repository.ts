import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../../database/connection";
import type {
  BillingFinancialSuspension,
  BillingFinancialSuspensionObligationSnapshot,
  BillingFinancialSuspensionWithObligations,
} from "../../types/billing-financial-suspension";
import type {
  BillingFinancialSuspensionCause,
  BillingFinancialSuspensionOrigin,
  BillingFinancialSuspensionResolutionCause,
} from "../../constants/billing-financial-suspension";
import {
  parseSqlServerDecimal18_6,
  quantizeToSqlDecimal18_6,
} from "../../utils/billing/commercial-benefit-decimal";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapSuspensionRow = (row: Record<string, unknown>): BillingFinancialSuspension => ({
  id: String(row.id),
  companyId: String(row.company_id),
  suspensionCause: String(row.suspension_cause) as BillingFinancialSuspensionCause,
  origin: String(row.origin) as BillingFinancialSuspensionOrigin,
  startedAt: toIso(row.started_at as Date | string),
  resolvedAt: row.resolved_at == null ? null : toIso(row.resolved_at as Date | string),
  resolutionCause:
    row.resolution_cause == null
      ? null
      : (String(row.resolution_cause) as BillingFinancialSuspensionResolutionCause),
  adminActorUserId: row.admin_actor_user_id == null ? null : String(row.admin_actor_user_id),
  createdAt: toIso(row.created_at as Date | string),
  updatedAt: toIso(row.updated_at as Date | string),
});

const mapObligationRow = (
  row: Record<string, unknown>,
): BillingFinancialSuspensionObligationSnapshot => ({
  suspensionId: String(row.suspension_id),
  companyId: String(row.company_id),
  obligationId: String(row.obligation_id),
  snapshotPendingBalance: parseSqlServerDecimal18_6(row.snapshot_pending_balance),
  snapshotCurrency: String(row.snapshot_currency),
  snapshotDueAt: toIso(row.snapshot_due_at as Date | string),
});

const requestFrom = (transaction?: sql.Transaction) =>
  transaction ? new sql.Request(transaction) : getPool().request();

const loadObligationsForCompany = async (
  transaction: sql.Transaction | undefined,
  companyId: string,
): Promise<Map<string, BillingFinancialSuspensionObligationSnapshot[]>> => {
  const result = await requestFrom(transaction)
    .input("companyId", sql.UniqueIdentifier, companyId)
    .query(`
      SELECT
        so.suspension_id,
        so.company_id,
        so.obligation_id,
        CONVERT(VARCHAR(40), so.snapshot_pending_balance) AS snapshot_pending_balance,
        so.snapshot_currency,
        so.snapshot_due_at
      FROM dbo.billing_financial_suspension_obligations so
      WHERE so.company_id = @companyId
      ORDER BY so.snapshot_due_at ASC, so.obligation_id ASC
    `);
  const grouped = new Map<string, BillingFinancialSuspensionObligationSnapshot[]>();
  for (const row of result.recordset) {
    const mapped = mapObligationRow(row as Record<string, unknown>);
    const list = grouped.get(mapped.suspensionId.toUpperCase()) ?? [];
    list.push(mapped);
    grouped.set(mapped.suspensionId.toUpperCase(), list);
  }
  return grouped;
};

const attachObligations = async (
  transaction: sql.Transaction | undefined,
  companyId: string,
  suspensions: BillingFinancialSuspension[],
): Promise<BillingFinancialSuspensionWithObligations[]> => {
  const obligationsById = await loadObligationsForCompany(transaction, companyId);
  return suspensions.map((suspension) => ({
    ...suspension,
    obligations: obligationsById.get(suspension.id.toUpperCase()) ?? [],
  }));
};

export const billingFinancialSuspensionRepository = {
  async findOpenAutomaticByCompany(companyId: string): Promise<BillingFinancialSuspension | null> {
    return this.findOpenAutomaticByCompanyInTransaction(null, companyId);
  },

  async findOpenAutomaticByCompanyInTransaction(
    transaction: sql.Transaction | null,
    companyId: string,
  ): Promise<BillingFinancialSuspension | null> {
    const result = await requestFrom(transaction ?? undefined)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT TOP 1
          id, company_id, suspension_cause, origin, started_at, resolved_at,
          resolution_cause, admin_actor_user_id, created_at, updated_at
        FROM dbo.billing_financial_suspensions WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND resolved_at IS NULL
          AND suspension_cause = N'AUTOMATIC_DELINQUENCY'
      `);
    const row = result.recordset[0];
    return row ? mapSuspensionRow(row as Record<string, unknown>) : null;
  },

  async insertSuspensionInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      suspensionCause: BillingFinancialSuspensionCause;
      origin: BillingFinancialSuspensionOrigin;
      startedAt: Date;
      adminActorUserId?: string | null;
    },
  ): Promise<BillingFinancialSuspension> {
    const id = randomUUID();
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("suspensionCause", sql.NVarChar(40), input.suspensionCause)
      .input("origin", sql.NVarChar(30), input.origin)
      .input("startedAt", sql.DateTime2, input.startedAt)
      .input("adminActorUserId", sql.UniqueIdentifier, input.adminActorUserId ?? null)
      .query(`
        INSERT INTO dbo.billing_financial_suspensions (
          id, company_id, suspension_cause, origin, started_at, admin_actor_user_id
        )
        OUTPUT
          INSERTED.id,
          INSERTED.company_id,
          INSERTED.suspension_cause,
          INSERTED.origin,
          INSERTED.started_at,
          INSERTED.resolved_at,
          INSERTED.resolution_cause,
          INSERTED.admin_actor_user_id,
          INSERTED.created_at,
          INSERTED.updated_at
        VALUES (
          @id, @companyId, @suspensionCause, @origin, @startedAt, @adminActorUserId
        );
      `);
    return mapSuspensionRow(result.recordset[0] as Record<string, unknown>);
  },

  async findOpenAutomaticWithObligationsInTransaction(
    transaction: sql.Transaction,
    companyId: string,
  ): Promise<BillingFinancialSuspensionWithObligations | null> {
    const suspension = await this.findOpenAutomaticByCompanyInTransaction(transaction, companyId);
    if (!suspension) {
      return null;
    }
    const withObligations = await attachObligations(transaction, companyId, [suspension]);
    return withObligations[0] ?? null;
  },

  /**
   * Appends immutable causal snapshots for a new episode. Never updates or deletes existing rows.
   */
  async insertInitialCausalObligationsInTransaction(
    transaction: sql.Transaction,
    input: {
      suspensionId: string;
      companyId: string;
      obligations: Array<{
        obligationId: string;
        snapshotPendingBalance: string;
        snapshotCurrency: string;
        snapshotDueAt: Date;
      }>;
    },
  ): Promise<void> {
    for (const obligation of input.obligations) {
      const pendingText = quantizeToSqlDecimal18_6(obligation.snapshotPendingBalance);
      await new sql.Request(transaction)
        .input("suspensionId", sql.UniqueIdentifier, input.suspensionId)
        .input("companyId", sql.UniqueIdentifier, input.companyId)
        .input("obligationId", sql.UniqueIdentifier, obligation.obligationId)
        .input("pendingBalanceText", sql.NVarChar(40), pendingText)
        .input("currency", sql.Char(3), obligation.snapshotCurrency)
        .input("dueAt", sql.DateTime2, obligation.snapshotDueAt)
        .query(`
          IF NOT EXISTS (
            SELECT 1
            FROM dbo.billing_financial_suspension_obligations
            WHERE suspension_id = @suspensionId
              AND company_id = @companyId
              AND obligation_id = @obligationId
          )
          BEGIN
            INSERT INTO dbo.billing_financial_suspension_obligations (
              suspension_id,
              company_id,
              obligation_id,
              snapshot_pending_balance,
              snapshot_currency,
              snapshot_due_at
            )
            VALUES (
              @suspensionId,
              @companyId,
              @obligationId,
              CAST(@pendingBalanceText AS DECIMAL(18, 6)),
              @currency,
              @dueAt
            );
          END;
        `);
    }
  },

  async resolveInTransaction(
    transaction: sql.Transaction,
    input: {
      suspensionId: string;
      companyId: string;
      resolvedAt: Date;
      resolutionCause: BillingFinancialSuspensionResolutionCause;
      adminActorUserId?: string | null;
    },
  ): Promise<BillingFinancialSuspension | null> {
    const result = await new sql.Request(transaction)
      .input("suspensionId", sql.UniqueIdentifier, input.suspensionId)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("resolvedAt", sql.DateTime2, input.resolvedAt)
      .input("resolutionCause", sql.NVarChar(40), input.resolutionCause)
      .input("adminActorUserId", sql.UniqueIdentifier, input.adminActorUserId ?? null)
      .query(`
        UPDATE dbo.billing_financial_suspensions
        SET
          resolved_at = @resolvedAt,
          resolution_cause = @resolutionCause,
          admin_actor_user_id = COALESCE(@adminActorUserId, admin_actor_user_id),
          updated_at = SYSUTCDATETIME()
        OUTPUT
          INSERTED.id,
          INSERTED.company_id,
          INSERTED.suspension_cause,
          INSERTED.origin,
          INSERTED.started_at,
          INSERTED.resolved_at,
          INSERTED.resolution_cause,
          INSERTED.admin_actor_user_id,
          INSERTED.created_at,
          INSERTED.updated_at
        WHERE id = @suspensionId
          AND company_id = @companyId
          AND resolved_at IS NULL;
      `);
    const row = result.recordset[0];
    return row ? mapSuspensionRow(row as Record<string, unknown>) : null;
  },

  async listHistoryByCompany(
    companyId: string,
  ): Promise<BillingFinancialSuspensionWithObligations[]> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT
          id, company_id, suspension_cause, origin, started_at, resolved_at,
          resolution_cause, admin_actor_user_id, created_at, updated_at
        FROM dbo.billing_financial_suspensions
        WHERE company_id = @companyId
        ORDER BY started_at DESC, id DESC
      `);
    const suspensions = result.recordset.map((row) =>
      mapSuspensionRow(row as Record<string, unknown>),
    );
    return attachObligations(undefined, companyId, suspensions);
  },

  async findWorkerCursor(workerName: string): Promise<{ lastCompanyId: string | null } | null> {
    const result = await getPool()
      .request()
      .input("workerName", sql.NVarChar(100), workerName)
      .query(`
        SELECT last_company_id
        FROM dbo.billing_financial_suspension_worker_cursors
        WHERE worker_name = @workerName
      `);
    const row = result.recordset[0] as { last_company_id: string | null } | undefined;
    if (!row) {
      return null;
    }
    return {
      lastCompanyId: row.last_company_id == null ? null : String(row.last_company_id),
    };
  },

  async listCompanyIdsForWorkerBatch(input: {
    afterCompanyId: string | null;
    limit: number;
  }): Promise<string[]> {
    const request = getPool()
      .request()
      .input("limit", sql.Int, input.limit)
      .input("afterCompanyId", sql.UniqueIdentifier, input.afterCompanyId);
    const result = await request.query(`
      SELECT DISTINCT TOP (@limit) company_id
      FROM dbo.billing_financial_obligations
      WHERE @afterCompanyId IS NULL OR company_id > @afterCompanyId
      ORDER BY company_id ASC
    `);
    return result.recordset.map((row) => String((row as { company_id: string }).company_id));
  },

  async upsertWorkerCursor(input: {
    workerName: string;
    lastCompanyId: string | null;
  }): Promise<void> {
    await getPool()
      .request()
      .input("workerName", sql.NVarChar(100), input.workerName)
      .input("lastCompanyId", sql.UniqueIdentifier, input.lastCompanyId)
      .query(`
        MERGE dbo.billing_financial_suspension_worker_cursors AS target
        USING (SELECT @workerName AS worker_name) AS source
        ON target.worker_name = source.worker_name
        WHEN MATCHED THEN
          UPDATE SET
            last_company_id = @lastCompanyId,
            updated_at = SYSUTCDATETIME()
        WHEN NOT MATCHED THEN
          INSERT (worker_name, last_company_id)
          VALUES (@workerName, @lastCompanyId);
      `);
  },
};