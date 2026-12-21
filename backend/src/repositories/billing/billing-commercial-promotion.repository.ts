import sql from "mssql";
import type {
  BillingCommercialPromotionEventType,
  BillingCommercialPromotionStageKind,
  BillingCommercialPromotionStatus,
} from "../../constants/billing-commercial-promotion";
import { getPool } from "../../database/connection";
import type {
  BillingCommercialPromotionEventRecord,
  BillingCommercialPromotionRecord,
  BillingCommercialPromotionStageInput,
} from "../../types/billing-commercial-promotion";
import { parseSqlServerDecimal18_6 } from "../../utils/billing/commercial-benefit-decimal";

const toIso = (value: Date | string | null | undefined): string | null => {
  if (value === null || value === undefined) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
};

const requiredIso = (value: Date | string): string => toIso(value) ?? new Date(value).toISOString();

const mapPromotion = (row: Record<string, unknown>): BillingCommercialPromotionRecord => ({
  id: String(row.id).toLowerCase(),
  promotionCode: String(row.promotion_code),
  displayName: String(row.display_name),
  description: row.description ? String(row.description) : null,
  status: String(row.status) as BillingCommercialPromotionStatus,
  adhesionOpensAt: toIso(row.adhesion_opens_at as Date | string | null),
  adhesionClosesAt: toIso(row.adhesion_closes_at as Date | string | null),
  billingPlanId: String(row.billing_plan_id).toLowerCase(),
  referenceCurrency: String(row.reference_currency),
  referenceMonthlyAmount: parseSqlServerDecimal18_6(row.reference_monthly_amount),
  termsVersion: String(row.terms_version),
  cancellationPolicyJson: row.cancellation_policy_json
    ? String(row.cancellation_policy_json)
    : null,
  publicWebsiteEnabled: Boolean(row.public_website_enabled),
  createdByUserId: String(row.created_by_user_id).toLowerCase(),
  createdAt: requiredIso(row.created_at as Date | string),
  updatedAt: requiredIso(row.updated_at as Date | string),
});

const mapStage = (row: Record<string, unknown>): BillingCommercialPromotionStageInput => ({
  stageOrder: Number(row.stage_order),
  stageKind: String(row.stage_kind) as BillingCommercialPromotionStageKind,
  periodCount: Number(row.period_count),
  contractualCommitment: Boolean(row.contractual_commitment),
});

const mapEvent = (row: Record<string, unknown>): BillingCommercialPromotionEventRecord => ({
  id: String(row.id).toLowerCase(),
  promotionId: String(row.promotion_id).toLowerCase(),
  eventType: String(row.event_type) as BillingCommercialPromotionEventType,
  fromStatus: row.from_status ? (String(row.from_status) as BillingCommercialPromotionStatus) : null,
  toStatus: row.to_status ? (String(row.to_status) as BillingCommercialPromotionStatus) : null,
  actorUserId: String(row.actor_user_id).toLowerCase(),
  occurredAt: requiredIso(row.occurred_at as Date | string),
  payloadJson: row.payload_json ? String(row.payload_json) : null,
});

const PROMOTION_COLUMNS = `
  p.id,
  p.promotion_code,
  p.display_name,
  p.description,
  p.status,
  p.adhesion_opens_at,
  p.adhesion_closes_at,
  p.billing_plan_id,
  CONVERT(varchar(40), p.reference_monthly_amount) AS reference_monthly_amount,
  p.reference_currency,
  p.terms_version,
  p.cancellation_policy_json,
  CAST(ISNULL(p.public_website_enabled, 0) AS bit) AS public_website_enabled,
  p.created_by_user_id,
  p.created_at,
  p.updated_at
`;

const requestFor = (transaction?: sql.Transaction | null): sql.Request =>
  transaction ? new sql.Request(transaction) : getPool().request();

const lockSql = (forUpdate: boolean): string => (forUpdate ? "WITH (UPDLOCK, HOLDLOCK)" : "");

export const billingCommercialPromotionRepository = {
  async userExists(userId: string, transaction?: sql.Transaction | null): Promise<boolean> {
    const result = await requestFor(transaction)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`SELECT TOP 1 id FROM dbo.users WHERE id = @userId AND active = 1`);
    return Boolean(result.recordset[0]);
  },

  async findById(
    promotionId: string,
    transaction?: sql.Transaction | null,
    forUpdate = false,
  ): Promise<BillingCommercialPromotionRecord | null> {
    const result = await requestFor(transaction)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .query(`
        SELECT TOP 1 ${PROMOTION_COLUMNS}
        FROM dbo.billing_commercial_promotions p ${lockSql(forUpdate)}
        WHERE p.id = @promotionId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapPromotion(row) : null;
  },

  async findByCode(
    promotionCode: string,
    transaction?: sql.Transaction | null,
    forUpdate = false,
  ): Promise<BillingCommercialPromotionRecord | null> {
    const result = await requestFor(transaction)
      .input("promotionCode", sql.NVarChar(64), promotionCode)
      .query(`
        SELECT TOP 1 ${PROMOTION_COLUMNS}
        FROM dbo.billing_commercial_promotions p ${lockSql(forUpdate)}
        WHERE p.promotion_code = @promotionCode
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapPromotion(row) : null;
  },

  async listStages(
    promotionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionStageInput[]> {
    const result = await requestFor(transaction)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .query(`
        SELECT stage_order, stage_kind, period_count, contractual_commitment
        FROM dbo.billing_commercial_promotion_stages
        WHERE promotion_id = @promotionId
        ORDER BY stage_order
      `);
    return result.recordset.map((row) => mapStage(row as Record<string, unknown>));
  },

  async listEligible(
    referenceNow: Date,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionRecord[]> {
    const result = await requestFor(transaction)
      .input("referenceNow", sql.DateTime2, referenceNow)
      .query(`
        SELECT ${PROMOTION_COLUMNS}
        FROM dbo.billing_commercial_promotions p
        WHERE p.status = N'ACTIVE'
          AND (p.adhesion_opens_at IS NULL OR p.adhesion_opens_at <= @referenceNow)
          AND (p.adhesion_closes_at IS NULL OR p.adhesion_closes_at > @referenceNow)
        ORDER BY p.promotion_code
      `);
    return result.recordset.map((row) => mapPromotion(row as Record<string, unknown>));
  },

  async listPublicWebsiteEligible(
    referenceNow: Date,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionRecord[]> {
    const result = await requestFor(transaction)
      .input("referenceNow", sql.DateTime2, referenceNow)
      .query(`
        SELECT ${PROMOTION_COLUMNS}
        FROM dbo.billing_commercial_promotions p
        WHERE p.status = N'ACTIVE'
          AND ISNULL(p.public_website_enabled, 0) = 1
          AND (p.adhesion_opens_at IS NULL OR p.adhesion_opens_at <= @referenceNow)
          AND (p.adhesion_closes_at IS NULL OR p.adhesion_closes_at > @referenceNow)
        ORDER BY p.promotion_code
      `);
    return result.recordset.map((row) => mapPromotion(row as Record<string, unknown>));
  },

  async countAdhesions(promotionId: string, transaction: sql.Transaction): Promise<number> {
    const result = await requestFor(transaction)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .query(`
        SELECT COUNT(*) AS adhesion_count
        FROM dbo.billing_commercial_promotion_adhesions WITH (UPDLOCK, HOLDLOCK)
        WHERE promotion_id = @promotionId
      `);
    return Number(result.recordset[0]?.adhesion_count ?? 0);
  },

  async countAdhesionsReadOnly(
    promotionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<number> {
    const result = await requestFor(transaction)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .query(`
        SELECT COUNT(*) AS adhesion_count
        FROM dbo.billing_commercial_promotion_adhesions
        WHERE promotion_id = @promotionId
      `);
    return Number(result.recordset[0]?.adhesion_count ?? 0);
  },

  async listForAdmin(input: {
    status?: BillingCommercialPromotionStatus;
    limit: number;
    offset: number;
  }): Promise<{ rows: BillingCommercialPromotionRecord[]; total: number }> {
    const limit = Math.min(Math.max(input.limit, 1), 100);
    const offset = Math.max(input.offset, 0);
    const countResult = await requestFor(null)
      .input("status", sql.NVarChar(20), input.status ?? null)
      .query(`
        SELECT COUNT(*) AS total
        FROM dbo.billing_commercial_promotions p
        WHERE (@status IS NULL OR p.status = @status)
      `);
    const total = Number(countResult.recordset[0]?.total ?? 0);
    const listResult = await requestFor(null)
      .input("status", sql.NVarChar(20), input.status ?? null)
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT ${PROMOTION_COLUMNS}
        FROM dbo.billing_commercial_promotions p
        WHERE (@status IS NULL OR p.status = @status)
        ORDER BY p.updated_at DESC, p.promotion_code
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    return {
      rows: listResult.recordset.map((row) => mapPromotion(row as Record<string, unknown>)),
      total,
    };
  },

  async insert(
    transaction: sql.Transaction,
    input: {
      id: string;
      promotionCode: string;
      displayName: string;
      description: string | null;
      adhesionOpensAt: Date | null;
      adhesionClosesAt: Date | null;
      billingPlanId: string;
      referenceCurrency: string;
      referenceMonthlyAmount: string;
      termsVersion: string;
      cancellationPolicyJson: string | null;
      createdByUserId: string;
      occurredAt: Date;
    },
  ): Promise<void> {
    await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, input.id)
      .input("promotionCode", sql.NVarChar(64), input.promotionCode)
      .input("displayName", sql.NVarChar(160), input.displayName)
      .input("description", sql.NVarChar(1000), input.description)
      .input("opensAt", sql.DateTime2, input.adhesionOpensAt)
      .input("closesAt", sql.DateTime2, input.adhesionClosesAt)
      .input("planId", sql.UniqueIdentifier, input.billingPlanId)
      .input("currency", sql.Char(3), input.referenceCurrency)
      .input("amount", sql.NVarChar(40), input.referenceMonthlyAmount)
      .input("termsVersion", sql.NVarChar(40), input.termsVersion)
      .input("cancellationPolicyJson", sql.NVarChar(2000), input.cancellationPolicyJson)
      .input("actorId", sql.UniqueIdentifier, input.createdByUserId)
      .input("occurredAt", sql.DateTime2, input.occurredAt)
      .query(`
        INSERT INTO dbo.billing_commercial_promotions (
          id, promotion_code, display_name, description, status,
          adhesion_opens_at, adhesion_closes_at, billing_plan_id,
          reference_currency, reference_monthly_amount, terms_version,
          cancellation_policy_json,
          created_by_user_id, created_at, updated_at
        )
        VALUES (
          @id, @promotionCode, @displayName, @description, N'DRAFT',
          @opensAt, @closesAt, @planId,
          @currency, CAST(@amount AS DECIMAL(18, 6)), @termsVersion,
          @cancellationPolicyJson,
          @actorId, @occurredAt, @occurredAt
        )
      `);
  },

  async replaceStages(
    transaction: sql.Transaction,
    promotionId: string,
    stages: readonly BillingCommercialPromotionStageInput[],
  ): Promise<void> {
    await requestFor(transaction)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .query(`
        DELETE FROM dbo.billing_commercial_promotion_stages
        WHERE promotion_id = @promotionId
      `);
    for (const stage of stages) {
      await requestFor(transaction)
        .input("promotionId", sql.UniqueIdentifier, promotionId)
        .input("stageOrder", sql.Int, stage.stageOrder)
        .input("stageKind", sql.NVarChar(40), stage.stageKind)
        .input("periodCount", sql.Int, stage.periodCount)
        .input("commitment", sql.Bit, stage.contractualCommitment ? 1 : 0)
        .query(`
          INSERT INTO dbo.billing_commercial_promotion_stages (
            promotion_id, stage_order, stage_kind, period_count, contractual_commitment
          )
          VALUES (@promotionId, @stageOrder, @stageKind, @periodCount, @commitment)
        `);
    }
  },

  async updateDraft(
    transaction: sql.Transaction,
    input: {
      id: string;
      displayName: string;
      description: string | null;
      adhesionOpensAt: Date | null;
      adhesionClosesAt: Date | null;
      billingPlanId: string;
      referenceCurrency: string;
      referenceMonthlyAmount: string;
      termsVersion: string;
      cancellationPolicyJson: string | null;
      updatedAt: Date;
    },
  ): Promise<boolean> {
    const result = await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, input.id)
      .input("displayName", sql.NVarChar(160), input.displayName)
      .input("description", sql.NVarChar(1000), input.description)
      .input("opensAt", sql.DateTime2, input.adhesionOpensAt)
      .input("closesAt", sql.DateTime2, input.adhesionClosesAt)
      .input("planId", sql.UniqueIdentifier, input.billingPlanId)
      .input("currency", sql.Char(3), input.referenceCurrency)
      .input("amount", sql.NVarChar(40), input.referenceMonthlyAmount)
      .input("termsVersion", sql.NVarChar(40), input.termsVersion)
      .input("cancellationPolicyJson", sql.NVarChar(2000), input.cancellationPolicyJson)
      .input("updatedAt", sql.DateTime2, input.updatedAt)
      .query(`
        UPDATE dbo.billing_commercial_promotions
        SET display_name = @displayName,
            description = @description,
            adhesion_opens_at = @opensAt,
            adhesion_closes_at = @closesAt,
            billing_plan_id = @planId,
            reference_currency = @currency,
            reference_monthly_amount = CAST(@amount AS DECIMAL(18, 6)),
            terms_version = @termsVersion,
            cancellation_policy_json = @cancellationPolicyJson,
            updated_at = @updatedAt
        WHERE id = @id
          AND status = N'DRAFT'
      `);
    return (result.rowsAffected[0] ?? 0) > 0;
  },

  async updatePublicWebsiteEnabled(
    transaction: sql.Transaction,
    input: {
      id: string;
      enabled: boolean;
      updatedAt: Date;
    },
  ): Promise<boolean> {
    const result = await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, input.id)
      .input("enabled", sql.Bit, input.enabled ? 1 : 0)
      .input("updatedAt", sql.DateTime2, input.updatedAt)
      .query(`
        UPDATE dbo.billing_commercial_promotions
        SET public_website_enabled = @enabled,
            updated_at = @updatedAt
        WHERE id = @id
          AND status IN (N'ACTIVE', N'PAUSED')
      `);
    return (result.rowsAffected[0] ?? 0) > 0;
  },

  async updateStatus(
    transaction: sql.Transaction,
    input: {
      id: string;
      fromStatus: BillingCommercialPromotionStatus;
      toStatus: BillingCommercialPromotionStatus;
      updatedAt: Date;
    },
  ): Promise<boolean> {
    const result = await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, input.id)
      .input("fromStatus", sql.NVarChar(20), input.fromStatus)
      .input("toStatus", sql.NVarChar(20), input.toStatus)
      .input("updatedAt", sql.DateTime2, input.updatedAt)
      .query(`
        UPDATE dbo.billing_commercial_promotions
        SET status = @toStatus,
            updated_at = @updatedAt
        WHERE id = @id
          AND status = @fromStatus
      `);
    return (result.rowsAffected[0] ?? 0) > 0;
  },

  async insertEvent(
    transaction: sql.Transaction,
    input: {
      id: string;
      promotionId: string;
      eventType: BillingCommercialPromotionEventType;
      fromStatus: BillingCommercialPromotionStatus | null;
      toStatus: BillingCommercialPromotionStatus | null;
      actorUserId: string;
      occurredAt: Date;
      payloadJson: string | null;
    },
  ): Promise<void> {
    await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, input.id)
      .input("promotionId", sql.UniqueIdentifier, input.promotionId)
      .input("eventType", sql.NVarChar(40), input.eventType)
      .input("fromStatus", sql.NVarChar(20), input.fromStatus)
      .input("toStatus", sql.NVarChar(20), input.toStatus)
      .input("actorId", sql.UniqueIdentifier, input.actorUserId)
      .input("occurredAt", sql.DateTime2, input.occurredAt)
      .input("payloadJson", sql.NVarChar(sql.MAX), input.payloadJson)
      .query(`
        INSERT INTO dbo.billing_commercial_promotion_events (
          id, promotion_id, event_type, from_status, to_status, actor_user_id, occurred_at, payload_json
        )
        VALUES (
          @id, @promotionId, @eventType, @fromStatus, @toStatus, @actorId, @occurredAt, @payloadJson
        )
      `);
  },

  async listEvents(
    promotionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionEventRecord[]> {
    const result = await requestFor(transaction)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .query(`
        SELECT id, promotion_id, event_type, from_status, to_status, actor_user_id, occurred_at, payload_json
        FROM dbo.billing_commercial_promotion_events
        WHERE promotion_id = @promotionId
        ORDER BY occurred_at, id
      `);
    return result.recordset.map((row) => mapEvent(row as Record<string, unknown>));
  },
};
