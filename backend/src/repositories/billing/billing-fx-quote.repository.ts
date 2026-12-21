import sql from "mssql";
import { randomUUID } from "node:crypto";
import { getPool } from "../../database/connection";
import type { BillingFxQuote } from "../../types/billing-fx-quote";
import { parseSqlServerFxRate, quantizeFxRate } from "../../utils/billing/billing-fx-decimal";

const FX_SELECT = `
  SELECT
    id,
    from_currency,
    to_currency,
    CONVERT(VARCHAR(40), rate) AS rate,
    source,
    effective_at,
    created_by_user_id,
    adjustment_reason,
    created_at
`;

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): BillingFxQuote => ({
  id: String(row.id),
  fromCurrency: String(row.from_currency),
  toCurrency: String(row.to_currency),
  rate: parseSqlServerFxRate(row.rate),
  source: String(row.source),
  effectiveAt: toIso(row.effective_at as Date | string),
  createdByUserId:
    row.created_by_user_id == null || row.created_by_user_id === undefined
      ? null
      : String(row.created_by_user_id),
  adjustmentReason:
    row.adjustment_reason == null || row.adjustment_reason === undefined
      ? null
      : String(row.adjustment_reason),
  createdAt: toIso(row.created_at as Date | string),
});

export const billingFxQuoteRepository = {
  async findById(id: string, transaction?: sql.Transaction): Promise<BillingFxQuote | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("id", sql.UniqueIdentifier, id)
      .query(`${FX_SELECT} FROM dbo.billing_fx_quotes WHERE id = @id`);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findEffectiveInTransaction(
    transaction: sql.Transaction,
    input: {
      fromCurrency: string;
      toCurrency: string;
      referenceAt: Date;
      notOlderThan: Date;
      allowedSources: readonly string[];
    },
  ): Promise<BillingFxQuote | null> {
    const allowedSources = [...new Set(input.allowedSources.map((s) => s.trim().toUpperCase()))].filter(
      Boolean,
    );
    if (allowedSources.length === 0) {
      return null;
    }
    const sourcesCsv = allowedSources.join(",");
    const result = await new sql.Request(transaction)
      .input("fromCurrency", sql.Char(3), input.fromCurrency)
      .input("toCurrency", sql.Char(3), input.toCurrency)
      .input("referenceAt", sql.DateTime2, input.referenceAt)
      .input("notOlderThan", sql.DateTime2, input.notOlderThan)
      .input("sourcesCsv", sql.NVarChar(4000), sourcesCsv)
      .query(`
        SELECT TOP (1)
          id,
          from_currency,
          to_currency,
          CONVERT(VARCHAR(40), rate) AS rate,
          source,
          effective_at,
          created_by_user_id,
          adjustment_reason,
          created_at
        FROM dbo.billing_fx_quotes WITH (UPDLOCK, HOLDLOCK)
        WHERE from_currency = @fromCurrency
          AND to_currency = @toCurrency
          AND effective_at <= @referenceAt
          AND effective_at >= @notOlderThan
          AND UPPER(source) IN (
            SELECT UPPER(LTRIM(RTRIM(value)))
            FROM STRING_SPLIT(@sourcesCsv, ',')
            WHERE LEN(LTRIM(RTRIM(value))) > 0
          )
        ORDER BY effective_at DESC, created_at DESC, id DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async insertInTransaction(
    transaction: sql.Transaction,
    input: {
      fromCurrency: string;
      toCurrency: string;
      rate: string;
      source: string;
      effectiveAt: Date;
      createdByUserId?: string | null;
      adjustmentReason?: string | null;
    },
  ): Promise<BillingFxQuote> {
    const id = randomUUID();
    const rateText = quantizeFxRate(input.rate);
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("fromCurrency", sql.Char(3), input.fromCurrency)
      .input("toCurrency", sql.Char(3), input.toCurrency)
      .input("rateText", sql.NVarChar(40), rateText)
      .input("source", sql.NVarChar(64), input.source)
      .input("effectiveAt", sql.DateTime2, input.effectiveAt)
      .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId ?? null)
      .input("adjustmentReason", sql.NVarChar(500), input.adjustmentReason ?? null)
      .query(`
        DECLARE @inserted TABLE (
          id UNIQUEIDENTIFIER NOT NULL,
          from_currency CHAR(3) NOT NULL,
          to_currency CHAR(3) NOT NULL,
          rate DECIMAL(18, 8) NOT NULL,
          source NVARCHAR(64) NOT NULL,
          effective_at DATETIME2 NOT NULL,
          created_by_user_id UNIQUEIDENTIFIER NULL,
          adjustment_reason NVARCHAR(500) NULL,
          created_at DATETIME2 NOT NULL
        );

        INSERT INTO dbo.billing_fx_quotes (
          id,
          from_currency,
          to_currency,
          rate,
          source,
          effective_at,
          created_by_user_id,
          adjustment_reason
        )
        OUTPUT
          INSERTED.id,
          INSERTED.from_currency,
          INSERTED.to_currency,
          INSERTED.rate,
          INSERTED.source,
          INSERTED.effective_at,
          INSERTED.created_by_user_id,
          INSERTED.adjustment_reason,
          INSERTED.created_at
        INTO @inserted
        VALUES (
          @id,
          @fromCurrency,
          @toCurrency,
          CAST(@rateText AS DECIMAL(18, 8)),
          @source,
          @effectiveAt,
          @createdByUserId,
          @adjustmentReason
        );

        SELECT
          id,
          from_currency,
          to_currency,
          CONVERT(VARCHAR(40), rate) AS rate,
          source,
          effective_at,
          created_by_user_id,
          adjustment_reason,
          created_at
        FROM @inserted;
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      throw new Error("FX quote insert returned no row");
    }
    return mapRow(row);
  },

  async listForAdmin(input: {
    fromCurrency?: string;
    toCurrency?: string;
    limit: number;
    offset: number;
  }): Promise<{ rows: BillingFxQuote[]; total: number }> {
    const limit = Math.min(Math.max(input.limit, 1), 100);
    const offset = Math.max(input.offset, 0);
    const fromCurrency = input.fromCurrency?.trim().toUpperCase() ?? null;
    const toCurrency = input.toCurrency?.trim().toUpperCase() ?? null;
    const countResult = await getPool()
      .request()
      .input("fromCurrency", sql.Char(3), fromCurrency)
      .input("toCurrency", sql.Char(3), toCurrency)
      .query(`
        SELECT COUNT(*) AS total
        FROM dbo.billing_fx_quotes q
        WHERE (@fromCurrency IS NULL OR q.from_currency = @fromCurrency)
          AND (@toCurrency IS NULL OR q.to_currency = @toCurrency)
      `);
    const total = Number(countResult.recordset[0]?.total ?? 0);
    const listResult = await getPool()
      .request()
      .input("fromCurrency", sql.Char(3), fromCurrency)
      .input("toCurrency", sql.Char(3), toCurrency)
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT
          id,
          from_currency,
          to_currency,
          CONVERT(VARCHAR(40), rate) AS rate,
          source,
          effective_at,
          created_by_user_id,
          adjustment_reason,
          created_at
        FROM dbo.billing_fx_quotes q
        WHERE (@fromCurrency IS NULL OR q.from_currency = @fromCurrency)
          AND (@toCurrency IS NULL OR q.to_currency = @toCurrency)
        ORDER BY q.effective_at DESC, q.created_at DESC, q.id DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    return {
      rows: listResult.recordset.map((row) => mapRow(row as Record<string, unknown>)),
      total,
    };
  },
};