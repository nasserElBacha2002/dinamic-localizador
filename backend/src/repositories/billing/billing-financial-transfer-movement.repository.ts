import sql from "mssql";
import { randomUUID } from "node:crypto";
import { getPool } from "../../database/connection";
import type {
  BillingFinancialTransferMovement,
  BillingFinancialTransferMovementKind,
} from "../../types/billing-financial-transfer-movement";
import { parseSqlServerDecimal18_6, quantizeToSqlDecimal18_6 } from "../../utils/billing/commercial-benefit-decimal";

const MOVEMENT_SELECT = `
  SELECT
    id,
    company_id,
    billing_financial_obligation_id,
    movement_kind,
    CONVERT(VARCHAR(40), amount) AS amount,
    currency,
    effective_at,
    bank_transfer_reference,
    notes,
    idempotency_key,
    reversed_movement_id,
    reversal_reason,
    recorded_by_user_id,
    created_at
`;

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): BillingFinancialTransferMovement => ({
  id: String(row.id),
  companyId: String(row.company_id),
  billingFinancialObligationId: String(row.billing_financial_obligation_id),
  movementKind: String(row.movement_kind) as BillingFinancialTransferMovementKind,
  amount: parseSqlServerDecimal18_6(row.amount),
  currency: String(row.currency),
  effectiveAt: toIso(row.effective_at as Date | string),
  bankTransferReference:
    row.bank_transfer_reference == null ? null : String(row.bank_transfer_reference),
  notes: row.notes == null ? null : String(row.notes),
  idempotencyKey: String(row.idempotency_key),
  reversedMovementId:
    row.reversed_movement_id == null ? null : String(row.reversed_movement_id),
  reversalReason: row.reversal_reason == null ? null : String(row.reversal_reason),
  recordedByUserId: String(row.recorded_by_user_id),
  createdAt: toIso(row.created_at as Date | string),
});

export const billingFinancialTransferMovementRepository = {
  async findByCompanyIdempotencyKeyInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    idempotencyKey: string,
  ): Promise<BillingFinancialTransferMovement | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("idempotencyKey", sql.NVarChar(128), idempotencyKey)
      .query(`
        ${MOVEMENT_SELECT}
        FROM dbo.billing_financial_transfer_movements WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId AND idempotency_key = @idempotencyKey
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findByIdForCompany(
    companyId: string,
    movementId: string,
  ): Promise<BillingFinancialTransferMovement | null> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("movementId", sql.UniqueIdentifier, movementId)
      .query(`
        ${MOVEMENT_SELECT}
        FROM dbo.billing_financial_transfer_movements
        WHERE company_id = @companyId AND id = @movementId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findByIdForCompanyInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    movementId: string,
  ): Promise<BillingFinancialTransferMovement | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("movementId", sql.UniqueIdentifier, movementId)
      .query(`
        ${MOVEMENT_SELECT}
        FROM dbo.billing_financial_transfer_movements WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId AND id = @movementId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findReversalForPaymentInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    paymentMovementId: string,
  ): Promise<BillingFinancialTransferMovement | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("paymentMovementId", sql.UniqueIdentifier, paymentMovementId)
      .query(`
        ${MOVEMENT_SELECT}
        FROM dbo.billing_financial_transfer_movements WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND reversed_movement_id = @paymentMovementId
          AND movement_kind = N'REVERSAL'
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async listByObligationForUpdate(
    transaction: sql.Transaction,
    companyId: string,
    obligationId: string,
  ): Promise<BillingFinancialTransferMovement[]> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("obligationId", sql.UniqueIdentifier, obligationId)
      .query(`
        ${MOVEMENT_SELECT}
        FROM dbo.billing_financial_transfer_movements WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND billing_financial_obligation_id = @obligationId
        ORDER BY effective_at ASC, created_at ASC
      `);
    return result.recordset.map((row) => mapRow(row as Record<string, unknown>));
  },

  async listByCompanyInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    obligationId?: string,
  ): Promise<BillingFinancialTransferMovement[]> {
    const request = new sql.Request(transaction);
    request.input("companyId", sql.UniqueIdentifier, companyId);
    let filter = "company_id = @companyId";
    if (obligationId) {
      request.input("obligationId", sql.UniqueIdentifier, obligationId);
      filter += " AND billing_financial_obligation_id = @obligationId";
    }
    const result = await request.query(`
      ${MOVEMENT_SELECT}
      FROM dbo.billing_financial_transfer_movements WITH (UPDLOCK, HOLDLOCK)
      WHERE ${filter}
      ORDER BY effective_at ASC, created_at ASC
    `);
    return result.recordset.map((row) => mapRow(row as Record<string, unknown>));
  },

  async listByCompanyAndObligationIds(
    companyId: string,
    obligationIds: string[],
  ): Promise<BillingFinancialTransferMovement[]> {
    if (obligationIds.length === 0) {
      return [];
    }
    const uniqueIds = [...new Set(obligationIds.map((id) => id.toUpperCase()))];
    const rows: BillingFinancialTransferMovement[] = [];
    const chunkSize = 100;
    for (let offset = 0; offset < uniqueIds.length; offset += chunkSize) {
      const chunk = uniqueIds.slice(offset, offset + chunkSize);
      const request = getPool().request();
      request.input("companyId", sql.UniqueIdentifier, companyId);
      const placeholders = chunk
        .map((id, index) => {
          const param = `obligationId${index}`;
          request.input(param, sql.UniqueIdentifier, id);
          return `@${param}`;
        })
        .join(", ");
      const result = await request.query(`
        ${MOVEMENT_SELECT}
        FROM dbo.billing_financial_transfer_movements
        WHERE company_id = @companyId
          AND billing_financial_obligation_id IN (${placeholders})
        ORDER BY effective_at ASC, created_at ASC
      `);
      rows.push(...result.recordset.map((row) => mapRow(row as Record<string, unknown>)));
    }
    return rows;
  },

  async listByCompany(
    companyId: string,
    obligationId?: string,
  ): Promise<BillingFinancialTransferMovement[]> {
    const request = getPool().request();
    request.input("companyId", sql.UniqueIdentifier, companyId);
    let filter = "company_id = @companyId";
    if (obligationId) {
      request.input("obligationId", sql.UniqueIdentifier, obligationId);
      filter += " AND billing_financial_obligation_id = @obligationId";
    }
    const result = await request.query(`
      ${MOVEMENT_SELECT}
      FROM dbo.billing_financial_transfer_movements
      WHERE ${filter}
      ORDER BY effective_at ASC, created_at ASC
    `);
    return result.recordset.map((row) => mapRow(row as Record<string, unknown>));
  },

  async insertInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      billingFinancialObligationId: string;
      movementKind: BillingFinancialTransferMovementKind;
      amount: string;
      currency: string;
      effectiveAt: Date;
      bankTransferReference?: string | null;
      notes?: string | null;
      idempotencyKey: string;
      reversedMovementId?: string | null;
      reversalReason?: string | null;
      recordedByUserId: string;
    },
  ): Promise<BillingFinancialTransferMovement> {
    const id = randomUUID();
    const amountText = quantizeToSqlDecimal18_6(input.amount);
    const currency = input.currency.trim().toUpperCase();
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("obligationId", sql.UniqueIdentifier, input.billingFinancialObligationId)
      .input("movementKind", sql.NVarChar(30), input.movementKind)
      .input("amountText", sql.NVarChar(40), amountText)
      .input("currency", sql.Char(3), currency)
      .input("effectiveAt", sql.DateTime2, input.effectiveAt)
      .input("bankTransferReference", sql.NVarChar(200), input.bankTransferReference ?? null)
      .input("notes", sql.NVarChar(500), input.notes ?? null)
      .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
      .input("reversedMovementId", sql.UniqueIdentifier, input.reversedMovementId ?? null)
      .input("reversalReason", sql.NVarChar(500), input.reversalReason ?? null)
      .input("recordedByUserId", sql.UniqueIdentifier, input.recordedByUserId)
      .query(`
        DECLARE @inserted TABLE (
          id UNIQUEIDENTIFIER NOT NULL,
          company_id UNIQUEIDENTIFIER NOT NULL,
          billing_financial_obligation_id UNIQUEIDENTIFIER NOT NULL,
          movement_kind NVARCHAR(30) NOT NULL,
          amount DECIMAL(18, 6) NOT NULL,
          currency CHAR(3) NOT NULL,
          effective_at DATETIME2 NOT NULL,
          bank_transfer_reference NVARCHAR(200) NULL,
          notes NVARCHAR(500) NULL,
          idempotency_key NVARCHAR(128) NOT NULL,
          reversed_movement_id UNIQUEIDENTIFIER NULL,
          reversal_reason NVARCHAR(500) NULL,
          recorded_by_user_id UNIQUEIDENTIFIER NOT NULL,
          created_at DATETIME2 NOT NULL
        );

        INSERT INTO dbo.billing_financial_transfer_movements (
          id,
          company_id,
          billing_financial_obligation_id,
          movement_kind,
          amount,
          currency,
          effective_at,
          bank_transfer_reference,
          notes,
          idempotency_key,
          reversed_movement_id,
          reversal_reason,
          recorded_by_user_id
        )
        OUTPUT
          INSERTED.id,
          INSERTED.company_id,
          INSERTED.billing_financial_obligation_id,
          INSERTED.movement_kind,
          INSERTED.amount,
          INSERTED.currency,
          INSERTED.effective_at,
          INSERTED.bank_transfer_reference,
          INSERTED.notes,
          INSERTED.idempotency_key,
          INSERTED.reversed_movement_id,
          INSERTED.reversal_reason,
          INSERTED.recorded_by_user_id,
          INSERTED.created_at
        INTO @inserted
        VALUES (
          @id,
          @companyId,
          @obligationId,
          @movementKind,
          CAST(@amountText AS DECIMAL(18, 6)),
          @currency,
          @effectiveAt,
          @bankTransferReference,
          @notes,
          @idempotencyKey,
          @reversedMovementId,
          @reversalReason,
          @recordedByUserId
        );

        SELECT
          id,
          company_id,
          billing_financial_obligation_id,
          movement_kind,
          CONVERT(VARCHAR(40), amount) AS amount,
          currency,
          effective_at,
          bank_transfer_reference,
          notes,
          idempotency_key,
          reversed_movement_id,
          reversal_reason,
          recorded_by_user_id,
          created_at
        FROM @inserted;
      `);
    const recordsets = Array.isArray(result.recordsets) ? result.recordsets : [result.recordset];
    const row = (recordsets[recordsets.length - 1]?.[0] ?? result.recordset[0]) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      throw new Error("Financial transfer movement insert returned no row");
    }
    return mapRow(row);
  },
};