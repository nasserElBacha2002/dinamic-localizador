import sql from "mssql";
import { randomUUID } from "node:crypto";
import { getPool } from "../../database/connection";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import type { BillingFxRoundingPolicy } from "../../constants/billing-fx";
import {
  parseSqlServerDecimal18_6,
  quantizeToSqlDecimal18_6,
} from "../../utils/billing/commercial-benefit-decimal";
import { parseSqlServerFxRate } from "../../utils/billing/billing-fx-decimal";

const OBLIGATION_SELECT = `
  SELECT
    id,
    company_id,
    billing_subscription_id,
    billing_subscription_term_id,
    contract_period_start,
    contract_period_end,
    CONVERT(VARCHAR(40), snapshot_agreed_amount) AS snapshot_agreed_amount,
    snapshot_currency,
    CONVERT(VARCHAR(40), settlement_agreed_amount) AS settlement_agreed_amount,
    settlement_currency,
    fx_quote_id,
    CONVERT(VARCHAR(40), fx_quote_rate) AS fx_quote_rate,
    fx_quote_source,
    fx_quote_effective_at,
    fx_rounding_policy,
    due_at,
    created_by_user_id,
    created_at
`;

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): BillingFinancialObligation => ({
  id: String(row.id),
  companyId: String(row.company_id),
  billingSubscriptionId: String(row.billing_subscription_id),
  billingSubscriptionTermId: String(row.billing_subscription_term_id),
  contractPeriodStart: toIso(row.contract_period_start as Date | string),
  contractPeriodEnd: toIso(row.contract_period_end as Date | string),
  snapshotAgreedAmount: parseSqlServerDecimal18_6(row.snapshot_agreed_amount),
  snapshotCurrency: String(row.snapshot_currency),
  settlementAgreedAmount: parseSqlServerDecimal18_6(
    row.settlement_agreed_amount ?? row.snapshot_agreed_amount,
  ),
  settlementCurrency: String(row.settlement_currency ?? row.snapshot_currency),
  fxQuoteId:
    row.fx_quote_id == null || row.fx_quote_id === undefined ? null : String(row.fx_quote_id),
  fxQuoteRate:
    row.fx_quote_rate == null || row.fx_quote_rate === undefined
      ? null
      : parseSqlServerFxRate(row.fx_quote_rate),
  fxQuoteSource:
    row.fx_quote_source == null || row.fx_quote_source === undefined
      ? null
      : String(row.fx_quote_source),
  fxQuoteEffectiveAt:
    row.fx_quote_effective_at == null || row.fx_quote_effective_at === undefined
      ? null
      : toIso(row.fx_quote_effective_at as Date | string),
  fxRoundingPolicy:
    row.fx_rounding_policy == null || row.fx_rounding_policy === undefined
      ? null
      : (String(row.fx_rounding_policy) as BillingFxRoundingPolicy),
  dueAt: toIso(row.due_at as Date | string),
  createdByUserId:
    row.created_by_user_id == null || row.created_by_user_id === undefined
      ? null
      : String(row.created_by_user_id),
  createdAt: toIso(row.created_at as Date | string),
});

export const billingFinancialObligationRepository = {
  async findByIdForCompany(
    companyId: string,
    obligationId: string,
    transaction?: sql.Transaction,
  ): Promise<BillingFinancialObligation | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("obligationId", sql.UniqueIdentifier, obligationId)
      .query(`
        ${OBLIGATION_SELECT}
        FROM dbo.billing_financial_obligations
        WHERE company_id = @companyId AND id = @obligationId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findByIdForCompanyForUpdate(
    transaction: sql.Transaction,
    companyId: string,
    obligationId: string,
  ): Promise<BillingFinancialObligation | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("obligationId", sql.UniqueIdentifier, obligationId)
      .query(`
        ${OBLIGATION_SELECT}
        FROM dbo.billing_financial_obligations WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId AND id = @obligationId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async listObligationIdsByCompanySorted(companyId: string): Promise<string[]> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT id
        FROM dbo.billing_financial_obligations
        WHERE company_id = @companyId
        ORDER BY id ASC
      `);
    return result.recordset.map((row) => String((row as { id: string }).id));
  },

  async listObligationIdsByCompanySortedInTransaction(
    transaction: sql.Transaction,
    companyId: string,
  ): Promise<string[]> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT id
        FROM dbo.billing_financial_obligations WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
        ORDER BY id ASC
      `);
    return result.recordset.map((row) => String((row as { id: string }).id));
  },

  async listAllByCompanyForUpdate(
    transaction: sql.Transaction,
    companyId: string,
  ): Promise<BillingFinancialObligation[]> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        ${OBLIGATION_SELECT}
        FROM dbo.billing_financial_obligations WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
        ORDER BY due_at ASC, contract_period_start ASC
      `);
    return result.recordset.map((row) => mapRow(row as Record<string, unknown>));
  },

  async findByContractPeriodInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      billingSubscriptionId: string;
      contractPeriodStart: Date;
      contractPeriodEnd: Date;
    },
  ): Promise<BillingFinancialObligation | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("billingSubscriptionId", sql.UniqueIdentifier, input.billingSubscriptionId)
      .input("contractPeriodStart", sql.DateTime2, input.contractPeriodStart)
      .input("contractPeriodEnd", sql.DateTime2, input.contractPeriodEnd)
      .query(`
        ${OBLIGATION_SELECT}
        FROM dbo.billing_financial_obligations WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND billing_subscription_id = @billingSubscriptionId
          AND contract_period_start = @contractPeriodStart
          AND contract_period_end = @contractPeriodEnd
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findLatestContractPeriodEndForSubscription(
    companyId: string,
    billingSubscriptionId: string,
  ): Promise<Date | null> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("billingSubscriptionId", sql.UniqueIdentifier, billingSubscriptionId)
      .query(`
        SELECT TOP 1 contract_period_end
        FROM dbo.billing_financial_obligations
        WHERE company_id = @companyId
          AND billing_subscription_id = @billingSubscriptionId
        ORDER BY contract_period_end DESC
      `);
    const row = result.recordset[0] as { contract_period_end?: Date | string } | undefined;
    if (!row?.contract_period_end) {
      return null;
    }
    return new Date(row.contract_period_end);
  },

  async listBySubscriptionForUpdate(
    transaction: sql.Transaction,
    companyId: string,
    billingSubscriptionId: string,
  ): Promise<BillingFinancialObligation[]> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("billingSubscriptionId", sql.UniqueIdentifier, billingSubscriptionId)
      .query(`
        ${OBLIGATION_SELECT}
        FROM dbo.billing_financial_obligations WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND billing_subscription_id = @billingSubscriptionId
        ORDER BY contract_period_start ASC
      `);
    return result.recordset.map((row) => mapRow(row as Record<string, unknown>));
  },

  adminFilterClause(input: {
    companyId?: string;
    currency?: string;
    dueAtFrom?: Date;
    dueAtTo?: Date;
  }): { whereClause: string; bind: (request: sql.Request) => void } {
    const bind = (request: sql.Request): string[] => {
      const filters: string[] = [];
      if (input.companyId) {
        request.input("companyId", sql.UniqueIdentifier, input.companyId);
        filters.push("o.company_id = @companyId");
      }
      if (input.currency) {
        request.input("currency", sql.Char(3), input.currency.trim().toUpperCase());
        filters.push("o.snapshot_currency = @currency");
      }
      if (input.dueAtFrom) {
        request.input("dueAtFrom", sql.DateTime2, input.dueAtFrom);
        filters.push("o.due_at >= @dueAtFrom");
      }
      if (input.dueAtTo) {
        request.input("dueAtTo", sql.DateTime2, input.dueAtTo);
        filters.push("o.due_at <= @dueAtTo");
      }
      return filters;
    };
    const probe = bind(getPool().request());
    const whereClause = probe.length > 0 ? `WHERE ${probe.join(" AND ")}` : "";
    return {
      whereClause,
      bind: (request: sql.Request) => {
        bind(request);
      },
    };
  },

  async listForAdminFiltersPaged(input: {
    companyId?: string;
    currency?: string;
    dueAtFrom?: Date;
    dueAtTo?: Date;
    limit: number;
    offset: number;
  }): Promise<{
    rows: Array<BillingFinancialObligation & { companyName: string }>;
    total: number;
  }> {
    const limit = Math.min(Math.max(input.limit, 1), 500);
    const offset = Math.max(input.offset, 0);
    const { whereClause, bind } = billingFinancialObligationRepository.adminFilterClause(input);
    const countRequest = getPool().request();
    bind(countRequest);
    const countResult = await countRequest.query(`
      SELECT COUNT(1) AS total
      FROM dbo.billing_financial_obligations o
      INNER JOIN dbo.companies c ON c.id = o.company_id
      ${whereClause}
    `);
    const total = Number((countResult.recordset[0] as { total: number }).total ?? 0);

    const pageRequest = getPool().request();
    bind(pageRequest);
    pageRequest.input("limit", sql.Int, limit);
    pageRequest.input("offset", sql.Int, offset);
    const result = await pageRequest.query(`
      SELECT
        o.id,
        o.company_id,
        o.billing_subscription_id,
        o.billing_subscription_term_id,
        o.contract_period_start,
        o.contract_period_end,
        CONVERT(VARCHAR(40), o.snapshot_agreed_amount) AS snapshot_agreed_amount,
        o.snapshot_currency,
        o.due_at,
        o.created_by_user_id,
        o.created_at,
        c.name AS company_name
      FROM dbo.billing_financial_obligations o
      INNER JOIN dbo.companies c ON c.id = o.company_id
      ${whereClause}
      ORDER BY o.due_at ASC, o.id ASC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);
    const rows = result.recordset.map((row) => {
      const obligation = mapRow(row as Record<string, unknown>);
      return {
        ...obligation,
        companyName: String((row as { company_name: string }).company_name),
      };
    });
    return { rows, total };
  },

  async listByCompany(input: {
    companyId: string;
    billingSubscriptionId?: string;
    dueAtFrom?: Date;
    dueAtTo?: Date;
    limit?: number;
    offset?: number;
  }): Promise<{ obligations: BillingFinancialObligation[]; total: number }> {
    const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
    const offset = Math.max(input.offset ?? 0, 0);

    const bindFilters = (
      request: sql.Request,
    ): { filters: string[]; whereClause: string } => {
      request.input("companyId", sql.UniqueIdentifier, input.companyId);
      const filters: string[] = ["company_id = @companyId"];
      if (input.billingSubscriptionId) {
        request.input("billingSubscriptionId", sql.UniqueIdentifier, input.billingSubscriptionId);
        filters.push("billing_subscription_id = @billingSubscriptionId");
      }
      if (input.dueAtFrom) {
        request.input("dueAtFrom", sql.DateTime2, input.dueAtFrom);
        filters.push("due_at >= @dueAtFrom");
      }
      if (input.dueAtTo) {
        request.input("dueAtTo", sql.DateTime2, input.dueAtTo);
        filters.push("due_at <= @dueAtTo");
      }
      return { filters, whereClause: filters.join(" AND ") };
    };

    const countRequest = getPool().request();
    const { whereClause } = bindFilters(countRequest);

    const countResult = await countRequest.query(`
      SELECT COUNT(*) AS total
      FROM dbo.billing_financial_obligations
      WHERE ${whereClause}
    `);
    const total = Number(countResult.recordset[0]?.total ?? 0);

    const listRequest = getPool().request();
    bindFilters(listRequest);
    listRequest.input("limit", sql.Int, limit);
    listRequest.input("offset", sql.Int, offset);

    const listResult = await listRequest.query(`
      ${OBLIGATION_SELECT}
      FROM dbo.billing_financial_obligations
      WHERE ${whereClause}
      ORDER BY due_at ASC, contract_period_start ASC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    return {
      total,
      obligations: listResult.recordset.map((row) => mapRow(row as Record<string, unknown>)),
    };
  },

  async insertInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      billingSubscriptionId: string;
      billingSubscriptionTermId: string;
      contractPeriodStart: Date;
      contractPeriodEnd: Date;
      snapshotAgreedAmount: string;
      snapshotCurrency: string;
      settlementAgreedAmount?: string;
      settlementCurrency?: string;
      fxQuoteId?: string | null;
      fxQuoteRate?: string | null;
      fxQuoteSource?: string | null;
      fxQuoteEffectiveAt?: Date | null;
      fxRoundingPolicy?: string | null;
      dueAt: Date;
      createdByUserId?: string | null;
    },
  ): Promise<BillingFinancialObligation> {
    const id = randomUUID();
    const snapshotAmount = quantizeToSqlDecimal18_6(input.snapshotAgreedAmount);
    const settlementAmount = quantizeToSqlDecimal18_6(
      input.settlementAgreedAmount ?? input.snapshotAgreedAmount,
    );
    const settlementCurrency = (input.settlementCurrency ?? input.snapshotCurrency)
      .trim()
      .toUpperCase();
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, id)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("billingSubscriptionId", sql.UniqueIdentifier, input.billingSubscriptionId)
      .input("billingSubscriptionTermId", sql.UniqueIdentifier, input.billingSubscriptionTermId)
      .input("contractPeriodStart", sql.DateTime2, input.contractPeriodStart)
      .input("contractPeriodEnd", sql.DateTime2, input.contractPeriodEnd)
      .input("snapshotAgreedAmountText", sql.NVarChar(40), snapshotAmount)
      .input("snapshotCurrency", sql.Char(3), input.snapshotCurrency)
      .input("settlementAgreedAmountText", sql.NVarChar(40), settlementAmount)
      .input("settlementCurrency", sql.Char(3), settlementCurrency)
      .input("fxQuoteId", sql.UniqueIdentifier, input.fxQuoteId ?? null)
      .input("fxQuoteRateText", sql.NVarChar(40), input.fxQuoteRate ?? null)
      .input("fxQuoteSource", sql.NVarChar(64), input.fxQuoteSource ?? null)
      .input("fxQuoteEffectiveAt", sql.DateTime2, input.fxQuoteEffectiveAt ?? null)
      .input("fxRoundingPolicy", sql.NVarChar(40), input.fxRoundingPolicy ?? null)
      .input("dueAt", sql.DateTime2, input.dueAt)
      .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId ?? null)
      .query(`
        DECLARE @inserted TABLE (
          id UNIQUEIDENTIFIER NOT NULL,
          company_id UNIQUEIDENTIFIER NOT NULL,
          billing_subscription_id UNIQUEIDENTIFIER NOT NULL,
          billing_subscription_term_id UNIQUEIDENTIFIER NOT NULL,
          contract_period_start DATETIME2 NOT NULL,
          contract_period_end DATETIME2 NOT NULL,
          snapshot_agreed_amount DECIMAL(18, 6) NOT NULL,
          snapshot_currency CHAR(3) NOT NULL,
          settlement_agreed_amount DECIMAL(18, 6) NOT NULL,
          settlement_currency CHAR(3) NOT NULL,
          fx_quote_id UNIQUEIDENTIFIER NULL,
          fx_quote_rate DECIMAL(18, 8) NULL,
          fx_quote_source NVARCHAR(64) NULL,
          fx_quote_effective_at DATETIME2 NULL,
          fx_rounding_policy NVARCHAR(40) NULL,
          due_at DATETIME2 NOT NULL,
          created_by_user_id UNIQUEIDENTIFIER NULL,
          created_at DATETIME2 NOT NULL
        );

        INSERT INTO dbo.billing_financial_obligations (
          id,
          company_id,
          billing_subscription_id,
          billing_subscription_term_id,
          contract_period_start,
          contract_period_end,
          snapshot_agreed_amount,
          snapshot_currency,
          settlement_agreed_amount,
          settlement_currency,
          fx_quote_id,
          fx_quote_rate,
          fx_quote_source,
          fx_quote_effective_at,
          fx_rounding_policy,
          due_at,
          created_by_user_id
        )
        OUTPUT
          INSERTED.id,
          INSERTED.company_id,
          INSERTED.billing_subscription_id,
          INSERTED.billing_subscription_term_id,
          INSERTED.contract_period_start,
          INSERTED.contract_period_end,
          INSERTED.snapshot_agreed_amount,
          INSERTED.snapshot_currency,
          INSERTED.settlement_agreed_amount,
          INSERTED.settlement_currency,
          INSERTED.fx_quote_id,
          INSERTED.fx_quote_rate,
          INSERTED.fx_quote_source,
          INSERTED.fx_quote_effective_at,
          INSERTED.fx_rounding_policy,
          INSERTED.due_at,
          INSERTED.created_by_user_id,
          INSERTED.created_at
        INTO @inserted
        VALUES (
          @id,
          @companyId,
          @billingSubscriptionId,
          @billingSubscriptionTermId,
          @contractPeriodStart,
          @contractPeriodEnd,
          CAST(@snapshotAgreedAmountText AS DECIMAL(18, 6)),
          @snapshotCurrency,
          CAST(@settlementAgreedAmountText AS DECIMAL(18, 6)),
          @settlementCurrency,
          @fxQuoteId,
          CASE WHEN @fxQuoteRateText IS NULL THEN NULL ELSE CAST(@fxQuoteRateText AS DECIMAL(18, 8)) END,
          @fxQuoteSource,
          @fxQuoteEffectiveAt,
          @fxRoundingPolicy,
          @dueAt,
          @createdByUserId
        );

        SELECT
          id,
          company_id,
          billing_subscription_id,
          billing_subscription_term_id,
          contract_period_start,
          contract_period_end,
          CONVERT(VARCHAR(40), snapshot_agreed_amount) AS snapshot_agreed_amount,
          snapshot_currency,
          CONVERT(VARCHAR(40), settlement_agreed_amount) AS settlement_agreed_amount,
          settlement_currency,
          fx_quote_id,
          CONVERT(VARCHAR(40), fx_quote_rate) AS fx_quote_rate,
          fx_quote_source,
          fx_quote_effective_at,
          fx_rounding_policy,
          due_at,
          created_by_user_id,
          created_at
        FROM @inserted;
      `);
    const recordsets = Array.isArray(result.recordsets) ? result.recordsets : [result.recordset];
    const row = (recordsets[recordsets.length - 1]?.[0] ?? result.recordset[0]) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      throw new Error("Financial obligation insert returned no row");
    }
    return mapRow(row);
  },
};