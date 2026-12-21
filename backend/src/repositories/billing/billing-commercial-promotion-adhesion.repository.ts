import sql from "mssql";
import type {
  BillingCommercialPromotionAdhesionEventType,
  BillingCommercialPromotionAdhesionStatus,
  BillingCommercialPromotionStageKind,
} from "../../constants/billing-commercial-promotion";
import { getPool } from "../../database/connection";
import type {
  BillingCommercialPromotionAcceptanceRecord,
  BillingCommercialPromotionAdhesionEventRecord,
  BillingCommercialPromotionAdhesionRecord,
  BillingCommercialPromotionCalendarStage,
} from "../../types/billing-commercial-promotion";

const toIso = (value: Date | string | null | undefined): string | null => {
  if (value === null || value === undefined) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
};

const requiredIso = (value: Date | string): string => toIso(value) ?? new Date(value).toISOString();

const mapAdhesion = (row: Record<string, unknown>): BillingCommercialPromotionAdhesionRecord => ({
  id: String(row.id).toLowerCase(),
  companyId: String(row.company_id).toLowerCase(),
  billingSubscriptionId: row.billing_subscription_id
    ? String(row.billing_subscription_id).toLowerCase()
    : null,
  promotionId: String(row.promotion_id).toLowerCase(),
  termsVersion: String(row.terms_version),
  conditionsSnapshot: String(row.conditions_snapshot),
  conditionsDigest: String(row.conditions_digest).trim().toLowerCase(),
  status: String(row.status) as BillingCommercialPromotionAdhesionStatus,
  acceptanceResumeStatus: row.acceptance_resume_status
    ? (String(row.acceptance_resume_status) as BillingCommercialPromotionAdhesionStatus)
    : null,
  effectiveStartOn: String(row.effective_start_on),
  registeredAt: requiredIso(row.registered_at as Date | string),
  commitmentEndsOn: row.commitment_ends_on ? String(row.commitment_ends_on) : null,
  commitmentStartedOn: row.commitment_started_on ? String(row.commitment_started_on) : null,
  paidPeriodStartsOn: row.paid_period_starts_on ? String(row.paid_period_starts_on) : null,
  calendarEndsOn: String(row.calendar_ends_on),
  idempotencyKey: String(row.idempotency_key),
  createdByUserId: String(row.created_by_user_id).toLowerCase(),
  cancelledAt: toIso(row.cancelled_at as Date | string | null),
  cancelledByUserId: row.cancelled_by_user_id ? String(row.cancelled_by_user_id).toLowerCase() : null,
  cancellationReason: row.cancellation_reason ? String(row.cancellation_reason) : null,
  cancellationIdempotencyKey: row.cancellation_idempotency_key
    ? String(row.cancellation_idempotency_key)
    : null,
  createdAt: requiredIso(row.created_at as Date | string),
  updatedAt: requiredIso(row.updated_at as Date | string),
});

const mapStage = (row: Record<string, unknown>): BillingCommercialPromotionCalendarStage => ({
  stageOrder: Number(row.stage_order),
  stageKind: String(row.stage_kind) as BillingCommercialPromotionStageKind,
  periodCount: Number(row.period_count),
  contractualCommitment: Boolean(row.contractual_commitment),
  startsOn: String(row.starts_on),
  endsOn: String(row.ends_on),
});

const mapAcceptance = (row: Record<string, unknown>): BillingCommercialPromotionAcceptanceRecord => ({
  id: String(row.id).toLowerCase(),
  companyId: String(row.company_id).toLowerCase(),
  adhesionId: String(row.adhesion_id).toLowerCase(),
  acceptedByUserId: String(row.accepted_by_user_id).toLowerCase(),
  acceptedAt: requiredIso(row.accepted_at as Date | string),
  termsVersion: String(row.terms_version),
  conditionsSnapshot: String(row.conditions_snapshot),
  conditionsDigest: String(row.conditions_digest).trim().toLowerCase(),
  idempotencyKey: String(row.idempotency_key),
  createdAt: requiredIso(row.created_at as Date | string),
});

const mapEvent = (row: Record<string, unknown>): BillingCommercialPromotionAdhesionEventRecord => ({
  id: String(row.id).toLowerCase(),
  companyId: String(row.company_id).toLowerCase(),
  adhesionId: String(row.adhesion_id).toLowerCase(),
  eventType: String(row.event_type) as BillingCommercialPromotionAdhesionEventType,
  fromStatus: row.from_status
    ? (String(row.from_status) as BillingCommercialPromotionAdhesionStatus)
    : null,
  toStatus: row.to_status ? (String(row.to_status) as BillingCommercialPromotionAdhesionStatus) : null,
  actorUserId: String(row.actor_user_id).toLowerCase(),
  occurredAt: requiredIso(row.occurred_at as Date | string),
  idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
  payloadJson: row.payload_json ? String(row.payload_json) : null,
});

const ADHESION_COLUMNS = `
  a.id,
  a.company_id,
  a.billing_subscription_id,
  a.promotion_id,
  a.terms_version,
  a.conditions_snapshot,
  a.conditions_digest,
  a.status,
  a.acceptance_resume_status,
  CONVERT(char(10), a.effective_start_on, 23) AS effective_start_on,
  a.registered_at,
  CONVERT(char(10), a.commitment_ends_on, 23) AS commitment_ends_on,
  CONVERT(char(10), a.commitment_started_on, 23) AS commitment_started_on,
  CONVERT(char(10), a.paid_period_starts_on, 23) AS paid_period_starts_on,
  CONVERT(char(10), a.calendar_ends_on, 23) AS calendar_ends_on,
  a.idempotency_key,
  a.created_by_user_id,
  a.cancelled_at,
  a.cancelled_by_user_id,
  a.cancellation_reason,
  a.cancellation_idempotency_key,
  a.created_at,
  a.updated_at
`;

const requestFor = (transaction?: sql.Transaction | null): sql.Request =>
  transaction ? new sql.Request(transaction) : getPool().request();

const lockSql = (forUpdate: boolean): string => (forUpdate ? "WITH (UPDLOCK, HOLDLOCK)" : "");

export const billingCommercialPromotionAdhesionRepository = {
  async findById(
    companyId: string,
    adhesionId: string,
    transaction?: sql.Transaction | null,
    forUpdate = false,
  ): Promise<BillingCommercialPromotionAdhesionRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("adhesionId", sql.UniqueIdentifier, adhesionId)
      .query(`
        SELECT TOP 1 ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a ${lockSql(forUpdate)}
        WHERE a.company_id = @companyId
          AND a.id = @adhesionId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAdhesion(row) : null;
  },

  async findByIdempotencyKey(
    companyId: string,
    idempotencyKey: string,
    transaction?: sql.Transaction | null,
    forUpdate = false,
  ): Promise<BillingCommercialPromotionAdhesionRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("idempotencyKey", sql.NVarChar(128), idempotencyKey)
      .query(`
        SELECT TOP 1 ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a ${lockSql(forUpdate)}
        WHERE a.company_id = @companyId
          AND a.idempotency_key = @idempotencyKey
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAdhesion(row) : null;
  },

  async findByCompanyPromotion(
    companyId: string,
    promotionId: string,
    transaction?: sql.Transaction | null,
    forUpdate = false,
  ): Promise<BillingCommercialPromotionAdhesionRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("promotionId", sql.UniqueIdentifier, promotionId)
      .query(`
        SELECT TOP 1 ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a ${lockSql(forUpdate)}
        WHERE a.company_id = @companyId
          AND a.promotion_id = @promotionId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAdhesion(row) : null;
  },

  async listStages(
    companyId: string,
    adhesionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionCalendarStage[]> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("adhesionId", sql.UniqueIdentifier, adhesionId)
      .query(`
        SELECT
          stage_order,
          stage_kind,
          period_count,
          contractual_commitment,
          CONVERT(char(10), starts_on, 23) AS starts_on,
          CONVERT(char(10), ends_on, 23) AS ends_on
        FROM dbo.billing_commercial_promotion_adhesion_stages
        WHERE company_id = @companyId
          AND adhesion_id = @adhesionId
        ORDER BY stage_order
      `);
    return result.recordset.map((row) => mapStage(row as Record<string, unknown>));
  },

  async insert(
    transaction: sql.Transaction,
    input: {
      adhesion: {
        id: string;
        companyId: string;
        billingSubscriptionId: string;
        promotionId: string;
        termsVersion: string;
        conditionsSnapshot: string;
        conditionsDigest: string;
        effectiveStartOn: string;
        registeredAt: Date;
        commitmentEndsOn: string | null;
        paidPeriodStartsOn: string | null;
        calendarEndsOn: string;
        idempotencyKey: string;
        createdByUserId: string;
        occurredAt: Date;
      };
      stages: readonly BillingCommercialPromotionCalendarStage[];
    },
  ): Promise<void> {
    const row = input.adhesion;
    await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, row.id)
      .input("companyId", sql.UniqueIdentifier, row.companyId)
      .input("subscriptionId", sql.UniqueIdentifier, row.billingSubscriptionId)
      .input("promotionId", sql.UniqueIdentifier, row.promotionId)
      .input("termsVersion", sql.NVarChar(40), row.termsVersion)
      .input("snapshot", sql.NVarChar(sql.MAX), row.conditionsSnapshot)
      .input("digest", sql.Char(64), row.conditionsDigest)
      .input("effectiveStartOn", sql.Char(10), row.effectiveStartOn)
      .input("registeredAt", sql.DateTime2, row.registeredAt)
      .input("commitmentEndsOn", sql.Char(10), row.commitmentEndsOn)
      .input("paidPeriodStartsOn", sql.Char(10), row.paidPeriodStartsOn)
      .input("calendarEndsOn", sql.Char(10), row.calendarEndsOn)
      .input("idempotencyKey", sql.NVarChar(128), row.idempotencyKey)
      .input("actorId", sql.UniqueIdentifier, row.createdByUserId)
      .input("occurredAt", sql.DateTime2, row.occurredAt)
      .query(`
        INSERT INTO dbo.billing_commercial_promotion_adhesions (
          id, company_id, billing_subscription_id, promotion_id, terms_version, conditions_snapshot, conditions_digest,
          status, acceptance_resume_status, effective_start_on, registered_at,
          commitment_ends_on, paid_period_starts_on, calendar_ends_on,
          idempotency_key, created_by_user_id, created_at, updated_at
        )
        VALUES (
          @id, @companyId, @subscriptionId, @promotionId, @termsVersion, @snapshot, @digest,
          N'PENDING', NULL, CAST(@effectiveStartOn AS date), @registeredAt,
          CAST(@commitmentEndsOn AS date), CAST(@paidPeriodStartsOn AS date), CAST(@calendarEndsOn AS date),
          @idempotencyKey, @actorId, @occurredAt, @occurredAt
        )
      `);

    for (const stage of input.stages) {
      await requestFor(transaction)
        .input("companyId", sql.UniqueIdentifier, row.companyId)
        .input("adhesionId", sql.UniqueIdentifier, row.id)
        .input("stageOrder", sql.Int, stage.stageOrder)
        .input("stageKind", sql.NVarChar(40), stage.stageKind)
        .input("periodCount", sql.Int, stage.periodCount)
        .input("commitment", sql.Bit, stage.contractualCommitment ? 1 : 0)
        .input("startsOn", sql.Char(10), stage.startsOn)
        .input("endsOn", sql.Char(10), stage.endsOn)
        .query(`
          INSERT INTO dbo.billing_commercial_promotion_adhesion_stages (
            company_id, adhesion_id, stage_order, stage_kind, period_count,
            contractual_commitment, starts_on, ends_on
          )
          VALUES (
            @companyId, @adhesionId, @stageOrder, @stageKind, @periodCount,
            @commitment, CAST(@startsOn AS date), CAST(@endsOn AS date)
          )
        `);
    }
  },

  async updateStatus(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      adhesionId: string;
      fromStatus: BillingCommercialPromotionAdhesionStatus;
      toStatus: BillingCommercialPromotionAdhesionStatus;
      acceptanceResumeStatus: BillingCommercialPromotionAdhesionStatus | null;
      updatedAt: Date;
    },
  ): Promise<boolean> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("adhesionId", sql.UniqueIdentifier, input.adhesionId)
      .input("fromStatus", sql.NVarChar(30), input.fromStatus)
      .input("toStatus", sql.NVarChar(30), input.toStatus)
      .input("resumeStatus", sql.NVarChar(30), input.acceptanceResumeStatus)
      .input("updatedAt", sql.DateTime2, input.updatedAt)
      .query(`
        UPDATE dbo.billing_commercial_promotion_adhesions
        SET status = @toStatus,
            acceptance_resume_status = @resumeStatus,
            updated_at = @updatedAt
        WHERE company_id = @companyId
          AND id = @adhesionId
          AND status = @fromStatus
      `);
    return (result.rowsAffected[0] ?? 0) > 0;
  },

  async cancel(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      adhesionId: string;
      fromStatus: BillingCommercialPromotionAdhesionStatus;
      cancelledAt: Date;
      cancelledByUserId: string;
      cancellationReason: string;
      cancellationIdempotencyKey: string;
    },
  ): Promise<boolean> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("adhesionId", sql.UniqueIdentifier, input.adhesionId)
      .input("fromStatus", sql.NVarChar(30), input.fromStatus)
      .input("cancelledAt", sql.DateTime2, input.cancelledAt)
      .input("actorId", sql.UniqueIdentifier, input.cancelledByUserId)
      .input("reason", sql.NVarChar(400), input.cancellationReason)
      .input("cancelKey", sql.NVarChar(128), input.cancellationIdempotencyKey)
      .query(`
        UPDATE dbo.billing_commercial_promotion_adhesions
        SET status = N'CANCELLED',
            acceptance_resume_status = NULL,
            cancelled_at = @cancelledAt,
            cancelled_by_user_id = @actorId,
            cancellation_reason = @reason,
            cancellation_idempotency_key = @cancelKey,
            updated_at = @cancelledAt
        WHERE company_id = @companyId
          AND id = @adhesionId
          AND status = @fromStatus
      `);
    return (result.rowsAffected[0] ?? 0) > 0;
  },

  async findAcceptanceByAdhesion(
    companyId: string,
    adhesionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAcceptanceRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("adhesionId", sql.UniqueIdentifier, adhesionId)
      .query(`
        SELECT TOP 1
          id, company_id, adhesion_id, accepted_by_user_id, accepted_at, terms_version,
          conditions_snapshot, conditions_digest, idempotency_key, created_at
        FROM dbo.billing_commercial_promotion_acceptances
        WHERE company_id = @companyId
          AND adhesion_id = @adhesionId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAcceptance(row) : null;
  },

  async findAcceptanceByKey(
    companyId: string,
    idempotencyKey: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAcceptanceRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("idempotencyKey", sql.NVarChar(128), idempotencyKey)
      .query(`
        SELECT TOP 1
          id, company_id, adhesion_id, accepted_by_user_id, accepted_at, terms_version,
          conditions_snapshot, conditions_digest, idempotency_key, created_at
        FROM dbo.billing_commercial_promotion_acceptances
        WHERE company_id = @companyId
          AND idempotency_key = @idempotencyKey
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAcceptance(row) : null;
  },

  async insertAcceptance(
    transaction: sql.Transaction,
    input: {
      id: string;
      companyId: string;
      adhesionId: string;
      acceptedByUserId: string;
      acceptedAt: Date;
      termsVersion: string;
      conditionsSnapshot: string;
      conditionsDigest: string;
      idempotencyKey: string;
    },
  ): Promise<void> {
    await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, input.id)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("adhesionId", sql.UniqueIdentifier, input.adhesionId)
      .input("actorId", sql.UniqueIdentifier, input.acceptedByUserId)
      .input("acceptedAt", sql.DateTime2, input.acceptedAt)
      .input("termsVersion", sql.NVarChar(40), input.termsVersion)
      .input("snapshot", sql.NVarChar(sql.MAX), input.conditionsSnapshot)
      .input("digest", sql.Char(64), input.conditionsDigest)
      .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
      .query(`
        INSERT INTO dbo.billing_commercial_promotion_acceptances (
          id, company_id, adhesion_id, accepted_by_user_id, accepted_at, terms_version,
          conditions_snapshot, conditions_digest, idempotency_key, created_at
        )
        VALUES (
          @id, @companyId, @adhesionId, @actorId, @acceptedAt, @termsVersion,
          @snapshot, @digest, @idempotencyKey, @acceptedAt
        )
      `);
  },

  async findEventByKey(
    companyId: string,
    idempotencyKey: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAdhesionEventRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("idempotencyKey", sql.NVarChar(128), idempotencyKey)
      .query(`
        SELECT TOP 1
          id, company_id, adhesion_id, event_type, from_status, to_status,
          actor_user_id, occurred_at, idempotency_key, payload_json
        FROM dbo.billing_commercial_promotion_adhesion_events
        WHERE company_id = @companyId
          AND idempotency_key = @idempotencyKey
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapEvent(row) : null;
  },

  async insertEvent(
    transaction: sql.Transaction,
    input: {
      id: string;
      companyId: string;
      adhesionId: string;
      eventType: BillingCommercialPromotionAdhesionEventType;
      fromStatus: BillingCommercialPromotionAdhesionStatus | null;
      toStatus: BillingCommercialPromotionAdhesionStatus | null;
      actorUserId: string;
      occurredAt: Date;
      idempotencyKey: string | null;
      payloadJson: string | null;
    },
  ): Promise<void> {
    await requestFor(transaction)
      .input("id", sql.UniqueIdentifier, input.id)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("adhesionId", sql.UniqueIdentifier, input.adhesionId)
      .input("eventType", sql.NVarChar(40), input.eventType)
      .input("fromStatus", sql.NVarChar(30), input.fromStatus)
      .input("toStatus", sql.NVarChar(30), input.toStatus)
      .input("actorId", sql.UniqueIdentifier, input.actorUserId)
      .input("occurredAt", sql.DateTime2, input.occurredAt)
      .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
      .input("payloadJson", sql.NVarChar(sql.MAX), input.payloadJson)
      .query(`
        INSERT INTO dbo.billing_commercial_promotion_adhesion_events (
          id, company_id, adhesion_id, event_type, from_status, to_status,
          actor_user_id, occurred_at, idempotency_key, payload_json
        )
        VALUES (
          @id, @companyId, @adhesionId, @eventType, @fromStatus, @toStatus,
          @actorId, @occurredAt, @idempotencyKey, @payloadJson
        )
      `);
  },

  async listByCompany(
    companyId: string,
    input: { limit: number; offset: number },
  ): Promise<{ rows: BillingCommercialPromotionAdhesionRecord[]; total: number }> {
    const limit = Math.min(Math.max(input.limit, 1), 100);
    const offset = Math.max(input.offset, 0);
    const countResult = await requestFor(null)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS total
        FROM dbo.billing_commercial_promotion_adhesions a
        WHERE a.company_id = @companyId
      `);
    const total = Number(countResult.recordset[0]?.total ?? 0);
    const listResult = await requestFor(null)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a
        WHERE a.company_id = @companyId
        ORDER BY a.updated_at DESC, a.id
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    return {
      rows: listResult.recordset.map((row) => mapAdhesion(row as Record<string, unknown>)),
      total,
    };
  },

  async findLatestForCompany(
    companyId: string,
  ): Promise<BillingCommercialPromotionAdhesionRecord | null> {
    const result = await requestFor(null)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT TOP (1) ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a
        WHERE a.company_id = @companyId
        ORDER BY
          CASE WHEN a.status IN (N'CANCELLED', N'COMPLETED') THEN 1 ELSE 0 END,
          a.updated_at DESC,
          a.id DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAdhesion(row) : null;
  },

  async listLinkedBySubscriptionId(
    companyId: string,
    billingSubscriptionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAdhesionRecord[]> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("subscriptionId", sql.UniqueIdentifier, billingSubscriptionId)
      .query(`
        SELECT ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a
        WHERE a.company_id = @companyId
          AND a.billing_subscription_id = @subscriptionId
        ORDER BY a.registered_at DESC, a.id DESC
      `);
    return result.recordset.map((row) => mapAdhesion(row as Record<string, unknown>));
  },

  async findLatestLinkedBySubscriptionId(
    companyId: string,
    billingSubscriptionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAdhesionRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("subscriptionId", sql.UniqueIdentifier, billingSubscriptionId)
      .query(`
        SELECT TOP (1) ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a
        WHERE a.company_id = @companyId
          AND a.billing_subscription_id = @subscriptionId
        ORDER BY a.registered_at DESC, a.id DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAdhesion(row) : null;
  },

  async findOpenBySubscriptionId(
    companyId: string,
    billingSubscriptionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAdhesionRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("subscriptionId", sql.UniqueIdentifier, billingSubscriptionId)
      .query(`
        SELECT TOP (1) ${ADHESION_COLUMNS}
        FROM dbo.billing_commercial_promotion_adhesions a
        WHERE a.company_id = @companyId
          AND a.billing_subscription_id = @subscriptionId
          AND a.status NOT IN (N'CANCELLED', N'COMPLETED')
        ORDER BY a.updated_at DESC, a.id DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapAdhesion(row) : null;
  },

  async findLatestCancellationRequest(
    companyId: string,
    adhesionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAdhesionEventRecord | null> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("adhesionId", sql.UniqueIdentifier, adhesionId)
      .query(`
        SELECT TOP (1)
          id, company_id, adhesion_id, event_type, from_status, to_status,
          actor_user_id, occurred_at, idempotency_key, payload_json
        FROM dbo.billing_commercial_promotion_adhesion_events
        WHERE company_id = @companyId
          AND adhesion_id = @adhesionId
          AND event_type = N'CANCELLATION_REQUESTED'
        ORDER BY occurred_at DESC, id
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapEvent(row) : null;
  },

  async listNonTerminalByCompany(
    companyId: string,
    limit: number,
    transaction?: sql.Transaction | null,
  ): Promise<Pick<BillingCommercialPromotionAdhesionRecord, "id" | "status">[]> {
    const capped = Math.min(Math.max(limit, 1), 500);
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("limit", sql.Int, capped)
      .query(`
        SELECT TOP (@limit) a.id, a.status
        FROM dbo.billing_commercial_promotion_adhesions a
        WHERE a.company_id = @companyId
          AND a.status NOT IN (N'CANCELLED', N'COMPLETED')
        ORDER BY a.updated_at, a.id
      `);
    return result.recordset.map((row) => ({
      id: String((row as Record<string, unknown>).id).toLowerCase(),
      status: String((row as Record<string, unknown>).status) as BillingCommercialPromotionAdhesionStatus,
    }));
  },

  async setCommitmentStartedOnIfEmpty(
    transaction: sql.Transaction,
    input: { companyId: string; adhesionId: string; commitmentStartedOn: string },
  ): Promise<void> {
    await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("adhesionId", sql.UniqueIdentifier, input.adhesionId)
      .input("startedOn", sql.Char(10), input.commitmentStartedOn)
      .query(`
        UPDATE dbo.billing_commercial_promotion_adhesions
        SET commitment_started_on = CAST(@startedOn AS date)
        WHERE company_id = @companyId
          AND id = @adhesionId
          AND commitment_started_on IS NULL
      `);
  },

  async listEvents(
    companyId: string,
    adhesionId: string,
    transaction?: sql.Transaction | null,
  ): Promise<BillingCommercialPromotionAdhesionEventRecord[]> {
    const result = await requestFor(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("adhesionId", sql.UniqueIdentifier, adhesionId)
      .query(`
        SELECT
          id, company_id, adhesion_id, event_type, from_status, to_status,
          actor_user_id, occurred_at, idempotency_key, payload_json
        FROM dbo.billing_commercial_promotion_adhesion_events
        WHERE company_id = @companyId
          AND adhesion_id = @adhesionId
        ORDER BY occurred_at, id
      `);
    return result.recordset.map((row) => mapEvent(row as Record<string, unknown>));
  },
};
