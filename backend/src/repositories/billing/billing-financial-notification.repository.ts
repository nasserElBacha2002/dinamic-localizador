import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../../database/connection";
import {
  BILLING_FINANCIAL_NOTIFICATION_DEFAULT_MAX_ATTEMPTS,
  type BillingFinancialNotificationKind,
} from "../../constants/billing-financial-notification";
import type {
  BillingFinancialNotificationDelivery,
  ClaimedBillingFinancialNotificationDelivery,
} from "../../types/billing-financial-notification";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";
import { parseSqlServerDecimal18_6 } from "../../utils/billing/commercial-benefit-decimal";

const requestFrom = (transaction?: sql.Transaction) =>
  transaction ? new sql.Request(transaction) : getPool().request();

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): BillingFinancialNotificationDelivery => ({
  id: String(row.id),
  companyId: String(row.company_id),
  billingFinancialObligationId:
    row.billing_financial_obligation_id == null
      ? null
      : String(row.billing_financial_obligation_id),
  billingFinancialSuspensionId:
    row.billing_financial_suspension_id == null
      ? null
      : String(row.billing_financial_suspension_id),
  billingFinancialTransferMovementId:
    row.billing_financial_transfer_movement_id == null
      ? null
      : String(row.billing_financial_transfer_movement_id),
  notificationKind: String(row.notification_kind) as BillingFinancialNotificationKind,
  recipientEmail: String(row.recipient_email),
  scheduledAt: toIso(row.scheduled_at as Date | string),
  deliveryStatus: String(row.delivery_status) as BillingFinancialNotificationDelivery["deliveryStatus"],
  attemptCount: Number(row.attempt_count ?? 0),
  nextAttemptAt:
    row.next_attempt_at == null ? null : toIso(row.next_attempt_at as Date | string),
  leaseOwner: row.lease_owner == null ? null : String(row.lease_owner),
  leaseExpiresAt:
    row.lease_expires_at == null ? null : toIso(row.lease_expires_at as Date | string),
  processingClaimId:
    row.processing_claim_id == null ? null : String(row.processing_claim_id),
  sentAt: row.sent_at == null ? null : toIso(row.sent_at as Date | string),
  deduplicationKey: String(row.deduplication_key).trim(),
  eventMovementAmount:
    row.event_movement_amount == null ? null : parseSqlServerDecimal18_6(row.event_movement_amount),
  eventNetPaidAmount:
    row.event_net_paid_amount == null ? null : parseSqlServerDecimal18_6(row.event_net_paid_amount),
  eventPendingBalance:
    row.event_pending_balance == null ? null : parseSqlServerDecimal18_6(row.event_pending_balance),
  lastErrorCode: row.last_error_code == null ? null : String(row.last_error_code),
  lastErrorMessage:
    row.last_error_message == null ? null : String(row.last_error_message),
  emailTransport: row.email_transport == null ? null : String(row.email_transport),
  emailMessageId: row.email_message_id == null ? null : String(row.email_message_id),
  createdAt: toIso(row.created_at as Date | string),
  updatedAt: toIso(row.updated_at as Date | string),
});

/** Captures inserted/updated rows without conflicting with TR_bfnd_references_guard (OUTPUT INTO). */
const deliveryOutputInsertedTableSql = `
DECLARE @inserted TABLE (
  id UNIQUEIDENTIFIER NOT NULL,
  company_id UNIQUEIDENTIFIER NOT NULL,
  billing_financial_obligation_id UNIQUEIDENTIFIER NULL,
  billing_financial_suspension_id UNIQUEIDENTIFIER NULL,
  billing_financial_transfer_movement_id UNIQUEIDENTIFIER NULL,
  notification_kind NVARCHAR(60) NOT NULL,
  recipient_email NVARCHAR(255) NOT NULL,
  scheduled_at DATETIME2 NOT NULL,
  delivery_status NVARCHAR(20) NOT NULL,
  attempt_count INT NOT NULL,
  next_attempt_at DATETIME2 NULL,
  lease_owner NVARCHAR(100) NULL,
  lease_expires_at DATETIME2 NULL,
  processing_claim_id UNIQUEIDENTIFIER NULL,
  sent_at DATETIME2 NULL,
  deduplication_key CHAR(64) NOT NULL,
  event_movement_amount NVARCHAR(40) NULL,
  event_net_paid_amount NVARCHAR(40) NULL,
  event_pending_balance NVARCHAR(40) NULL,
  last_error_code NVARCHAR(80) NULL,
  last_error_message NVARCHAR(500) NULL,
  email_transport NVARCHAR(20) NULL,
  email_message_id NVARCHAR(255) NULL,
  created_at DATETIME2 NOT NULL,
  updated_at DATETIME2 NOT NULL
);
`;

const deliveryOutputIntoColumns = `
  INSERTED.id,
  INSERTED.company_id,
  INSERTED.billing_financial_obligation_id,
  INSERTED.billing_financial_suspension_id,
  INSERTED.billing_financial_transfer_movement_id,
  INSERTED.notification_kind,
  INSERTED.recipient_email,
  INSERTED.scheduled_at,
  INSERTED.delivery_status,
  INSERTED.attempt_count,
  INSERTED.next_attempt_at,
  INSERTED.lease_owner,
  INSERTED.lease_expires_at,
  INSERTED.processing_claim_id,
  INSERTED.sent_at,
  INSERTED.deduplication_key,
  INSERTED.event_movement_amount,
  INSERTED.event_net_paid_amount,
  INSERTED.event_pending_balance,
  INSERTED.last_error_code,
  INSERTED.last_error_message,
  INSERTED.email_transport,
  INSERTED.email_message_id,
  INSERTED.created_at,
  INSERTED.updated_at
`;

const selectCapturedDeliveryRow = `SELECT * FROM @inserted`;

const findByDedupKey = async (
  deduplicationKey: string,
  transaction?: sql.Transaction,
): Promise<BillingFinancialNotificationDelivery | null> => {
  const result = await requestFrom(transaction)
    .input("deduplicationKey", sql.Char(64), deduplicationKey)
    .query(`
      SELECT TOP 1 *
      FROM dbo.billing_financial_notification_deliveries WITH (UPDLOCK, HOLDLOCK)
      WHERE deduplication_key = @deduplicationKey
    `);
  if (!result.recordset[0]) {
    return null;
  }
  return mapRow(result.recordset[0] as Record<string, unknown>);
};

export const billingFinancialNotificationRepository = {
  async enqueueInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      billingFinancialObligationId?: string | null;
      billingFinancialTransferMovementId?: string | null;
      billingFinancialSuspensionId?: string | null;
      notificationKind: BillingFinancialNotificationKind;
      recipientEmail: string;
      scheduledAt: Date;
      deduplicationKey: string;
      eventMovementAmount?: string | null;
      eventNetPaidAmount?: string | null;
      eventPendingBalance?: string | null;
    },
  ): Promise<BillingFinancialNotificationDelivery> {
    if (input.billingFinancialTransferMovementId) {
      await this.assertMovementMatchesNotificationKind(transaction, {
        companyId: input.companyId,
        obligationId: input.billingFinancialObligationId ?? null,
        movementId: input.billingFinancialTransferMovementId,
        notificationKind: input.notificationKind,
      });
    }
    try {
      const result = await new sql.Request(transaction)
        .input("companyId", sql.UniqueIdentifier, input.companyId)
        .input(
          "obligationId",
          sql.UniqueIdentifier,
          input.billingFinancialObligationId ?? null,
        )
        .input(
          "movementId",
          sql.UniqueIdentifier,
          input.billingFinancialTransferMovementId ?? null,
        )
        .input(
          "suspensionId",
          sql.UniqueIdentifier,
          input.billingFinancialSuspensionId ?? null,
        )
        .input("notificationKind", sql.NVarChar(60), input.notificationKind)
        .input("recipientEmail", sql.NVarChar(255), input.recipientEmail.trim())
        .input("scheduledAt", sql.DateTime2, input.scheduledAt)
        .input("deduplicationKey", sql.Char(64), input.deduplicationKey)
        .input("eventMovementAmount", sql.NVarChar(40), input.eventMovementAmount ?? null)
        .input("eventNetPaidAmount", sql.NVarChar(40), input.eventNetPaidAmount ?? null)
        .input("eventPendingBalance", sql.NVarChar(40), input.eventPendingBalance ?? null)
        .query(`
          ${deliveryOutputInsertedTableSql}
          INSERT INTO dbo.billing_financial_notification_deliveries (
            company_id,
            billing_financial_obligation_id,
            billing_financial_transfer_movement_id,
            billing_financial_suspension_id,
            notification_kind,
            recipient_email,
            scheduled_at,
            delivery_status,
            deduplication_key,
            event_movement_amount,
            event_net_paid_amount,
            event_pending_balance
          )
          OUTPUT ${deliveryOutputIntoColumns}
          INTO @inserted
          VALUES (
            @companyId,
            @obligationId,
            @movementId,
            @suspensionId,
            @notificationKind,
            @recipientEmail,
            @scheduledAt,
            N'PENDING',
            @deduplicationKey,
            @eventMovementAmount,
            @eventNetPaidAmount,
            @eventPendingBalance
          );
          ${selectCapturedDeliveryRow}
        `);
      return mapRow(result.recordset[0] as Record<string, unknown>);
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      const existing = await findByDedupKey(input.deduplicationKey, transaction);
      if (existing) {
        const reactivated = await this.reactivateObsoleteCancelledDelivery(
          transaction,
          existing,
          input.scheduledAt,
          {
            eventMovementAmount: input.eventMovementAmount ?? null,
            eventNetPaidAmount: input.eventNetPaidAmount ?? null,
            eventPendingBalance: input.eventPendingBalance ?? null,
          },
        );
        return reactivated ?? existing;
      }
      throw error;
    }
  },

  async assertMovementMatchesNotificationKind(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      obligationId: string | null;
      movementId: string;
      notificationKind: BillingFinancialNotificationKind;
    },
  ): Promise<void> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("obligationId", sql.UniqueIdentifier, input.obligationId)
      .input("movementId", sql.UniqueIdentifier, input.movementId)
      .query(`
        SELECT movement_kind, billing_financial_obligation_id, company_id
        FROM dbo.billing_financial_transfer_movements WITH (UPDLOCK, HOLDLOCK)
        WHERE id = @movementId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      throw new Error("BILLING_FINANCIAL_NOTIFICATION_MOVEMENT_NOT_FOUND");
    }
    if (
      String(row.company_id).toUpperCase() !== input.companyId.toUpperCase() ||
      input.obligationId == null ||
      String(row.billing_financial_obligation_id).toUpperCase() !== input.obligationId.toUpperCase()
    ) {
      throw new Error("BILLING_FINANCIAL_NOTIFICATION_MOVEMENT_OBLIGATION_MISMATCH");
    }
    const kind = String(row.movement_kind);
    if (
      (input.notificationKind === "PAYMENT_PARTIAL" ||
        input.notificationKind === "PAYMENT_COMPLETE") &&
      kind !== "PAYMENT"
    ) {
      throw new Error("BILLING_FINANCIAL_NOTIFICATION_MOVEMENT_KIND_MISMATCH");
    }
    if (input.notificationKind === "PAYMENT_REVERSAL" && kind !== "REVERSAL") {
      throw new Error("BILLING_FINANCIAL_NOTIFICATION_MOVEMENT_KIND_MISMATCH");
    }
  },

  async reactivateObsoleteCancelledDelivery(
    transaction: sql.Transaction,
    existing: BillingFinancialNotificationDelivery,
    scheduledAt: Date,
    snapshots: {
      eventMovementAmount: string | null;
      eventNetPaidAmount: string | null;
      eventPendingBalance: string | null;
    },
  ): Promise<BillingFinancialNotificationDelivery | null> {
    if (existing.deliveryStatus !== "CANCELLED") {
      return null;
    }
    if (
      existing.lastErrorCode !== "OBSOLETE" &&
      existing.lastErrorCode !== "OBSOLETE_WINDOW"
    ) {
      return null;
    }
    if (
      existing.notificationKind !== "DUE_REMINDER_BEFORE" &&
      existing.notificationKind !== "DUE_REMINDER_ON"
    ) {
      return null;
    }
    const result = await new sql.Request(transaction)
      .input("id", sql.UniqueIdentifier, existing.id)
      .input("scheduledAt", sql.DateTime2, scheduledAt)
      .input("eventMovementAmount", sql.NVarChar(40), snapshots.eventMovementAmount)
      .input("eventNetPaidAmount", sql.NVarChar(40), snapshots.eventNetPaidAmount)
      .input("eventPendingBalance", sql.NVarChar(40), snapshots.eventPendingBalance)
      .query(`
        ${deliveryOutputInsertedTableSql}
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'PENDING',
            scheduled_at = @scheduledAt,
            event_movement_amount = @eventMovementAmount,
            event_net_paid_amount = @eventNetPaidAmount,
            event_pending_balance = @eventPendingBalance,
            last_error_code = NULL,
            last_error_message = NULL,
            attempt_count = 0,
            next_attempt_at = NULL,
            lease_owner = NULL,
            lease_expires_at = NULL,
            processing_claim_id = NULL,
            updated_at = SYSUTCDATETIME()
        OUTPUT ${deliveryOutputIntoColumns}
        INTO @inserted
        WHERE id = @id
          AND delivery_status = N'CANCELLED';
        ${selectCapturedDeliveryRow}
      `);
    if (!result.recordset[0]) {
      return null;
    }
    return mapRow(result.recordset[0] as Record<string, unknown>);
  },

  async renewProcessingLease(input: {
    id: string;
    claimId: string;
    leaseOwner: string;
    leaseSeconds: number;
  }): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, input.id)
      .input("claimId", sql.UniqueIdentifier, input.claimId)
      .input("leaseOwner", sql.NVarChar(100), input.leaseOwner)
      .input("leaseSeconds", sql.Int, input.leaseSeconds)
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET lease_expires_at = DATEADD(SECOND, @leaseSeconds, SYSUTCDATETIME()),
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND processing_claim_id = @claimId
          AND lease_owner = @leaseOwner
          AND delivery_status = N'PROCESSING'
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  findByDedupKey,

  async cancelPendingDueRemindersForObligationInTransaction(
    transaction: sql.Transaction,
    companyId: string,
    obligationId: string,
  ): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("obligationId", sql.UniqueIdentifier, obligationId)
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'CANCELLED',
            last_error_code = N'OBSOLETE',
            last_error_message = N'Obligation settled',
            lease_owner = NULL,
            lease_expires_at = NULL,
            processing_claim_id = NULL,
            updated_at = SYSUTCDATETIME()
        WHERE company_id = @companyId
          AND billing_financial_obligation_id = @obligationId
          AND notification_kind IN (N'DUE_REMINDER_BEFORE', N'DUE_REMINDER_ON')
          AND delivery_status IN (N'PENDING', N'FAILED', N'UNCERTAIN')
      `);
    return result.rowsAffected[0] ?? 0;
  },

  async recoverExpiredLeases(
    batchSize = 50,
    maxAttempts = BILLING_FINANCIAL_NOTIFICATION_DEFAULT_MAX_ATTEMPTS,
  ): Promise<number> {
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const result = await new sql.Request(transaction)
        .input("batchSize", sql.Int, batchSize)
        .input("maxAttempts", sql.Int, maxAttempts)
        .query(`
          ;WITH stale AS (
            SELECT TOP (@batchSize) id
            FROM dbo.billing_financial_notification_deliveries WITH (UPDLOCK, READPAST, ROWLOCK)
            WHERE delivery_status = N'PROCESSING'
              AND lease_expires_at IS NOT NULL
              AND lease_expires_at < SYSUTCDATETIME()
            ORDER BY lease_expires_at ASC
          )
          UPDATE n
          SET delivery_status = CASE
                WHEN n.attempt_count >= @maxAttempts THEN N'FAILED'
                ELSE N'PENDING'
              END,
              lease_owner = NULL,
              lease_expires_at = NULL,
              processing_claim_id = NULL,
              next_attempt_at = CASE
                WHEN n.attempt_count >= @maxAttempts THEN NULL
                ELSE SYSUTCDATETIME()
              END,
              last_error_code = CASE
                WHEN n.attempt_count >= @maxAttempts THEN N'LEASE_EXPIRED_MAX_ATTEMPTS'
                ELSE N'LEASE_EXPIRED'
              END,
              last_error_message = CASE
                WHEN n.attempt_count >= @maxAttempts THEN N'Processing lease expired; attempts exhausted'
                ELSE N'Processing lease expired'
              END,
              updated_at = SYSUTCDATETIME()
          FROM dbo.billing_financial_notification_deliveries n
          INNER JOIN stale s ON s.id = n.id
          WHERE n.delivery_status = N'PROCESSING'
        `);
      await transaction.commit();
      return result.rowsAffected[0] ?? 0;
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        /* ignore */
      }
      throw error;
    }
  },

  async claimNextOne(
    workerId: string,
    leaseSeconds: number,
    maxAttempts = BILLING_FINANCIAL_NOTIFICATION_DEFAULT_MAX_ATTEMPTS,
  ): Promise<ClaimedBillingFinancialNotificationDelivery | null> {
    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    const claimId = randomUUID();
    await transaction.begin();
    try {
      const result = await new sql.Request(transaction)
        .input("maxAttempts", sql.Int, maxAttempts)
        .input("leaseOwner", sql.NVarChar(100), workerId)
        .input("leaseSeconds", sql.Int, leaseSeconds)
        .input("claimId", sql.UniqueIdentifier, claimId)
        .query(`
          ${deliveryOutputInsertedTableSql}
          ;WITH next_row AS (
            SELECT TOP (1) id
            FROM dbo.billing_financial_notification_deliveries WITH (UPDLOCK, READPAST, ROWLOCK)
            WHERE attempt_count < @maxAttempts
              AND delivery_status IN (N'PENDING', N'FAILED', N'UNCERTAIN')
              AND scheduled_at <= SYSUTCDATETIME()
              AND (lease_expires_at IS NULL OR lease_expires_at < SYSUTCDATETIME())
              AND (
                delivery_status = N'PENDING'
                OR (
                  next_attempt_at IS NOT NULL
                  AND next_attempt_at <= SYSUTCDATETIME()
                )
              )
            ORDER BY
              CASE delivery_status WHEN N'PENDING' THEN 0 WHEN N'UNCERTAIN' THEN 1 ELSE 2 END,
              COALESCE(next_attempt_at, scheduled_at) ASC,
              created_at ASC
          )
          UPDATE n
          SET delivery_status = N'PROCESSING',
              attempt_count = attempt_count + 1,
              lease_owner = @leaseOwner,
              lease_expires_at = DATEADD(SECOND, @leaseSeconds, SYSUTCDATETIME()),
              processing_claim_id = @claimId,
              next_attempt_at = NULL,
              updated_at = SYSUTCDATETIME()
          OUTPUT ${deliveryOutputIntoColumns}
          INTO @inserted
          FROM dbo.billing_financial_notification_deliveries n
          INNER JOIN next_row r ON r.id = n.id;
          ${selectCapturedDeliveryRow}
        `);
      await transaction.commit();
      if (!result.recordset[0]) {
        return null;
      }
      return {
        delivery: mapRow(result.recordset[0] as Record<string, unknown>),
        claimId,
        leaseOwner: workerId,
      };
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        /* ignore */
      }
      throw error;
    }
  },

  async markSent(input: {
    id: string;
    claimId: string;
    leaseOwner: string;
    emailTransport: string | null;
    emailMessageId: string | null;
  }): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, input.id)
      .input("claimId", sql.UniqueIdentifier, input.claimId)
      .input("leaseOwner", sql.NVarChar(100), input.leaseOwner)
      .input("emailTransport", sql.NVarChar(20), input.emailTransport)
      .input("emailMessageId", sql.NVarChar(255), input.emailMessageId)
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'SENT',
            sent_at = SYSUTCDATETIME(),
            lease_owner = NULL,
            lease_expires_at = NULL,
            processing_claim_id = NULL,
            email_transport = @emailTransport,
            email_message_id = @emailMessageId,
            last_error_code = NULL,
            last_error_message = NULL,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND processing_claim_id = @claimId
          AND lease_owner = @leaseOwner
          AND delivery_status = N'PROCESSING'
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async markCancelled(input: {
    id: string;
    claimId?: string | null;
    leaseOwner?: string | null;
    errorCode: string;
    errorMessage: string;
  }): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, input.id)
      .input("claimId", sql.UniqueIdentifier, input.claimId ?? null)
      .input("leaseOwner", sql.NVarChar(100), input.leaseOwner ?? null)
      .input("errorCode", sql.NVarChar(80), input.errorCode)
      .input("errorMessage", sql.NVarChar(500), input.errorMessage.slice(0, 500))
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'CANCELLED',
            lease_owner = NULL,
            lease_expires_at = NULL,
            processing_claim_id = NULL,
            last_error_code = @errorCode,
            last_error_message = @errorMessage,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND (
            (@claimId IS NULL AND delivery_status IN (N'PENDING', N'FAILED', N'UNCERTAIN'))
            OR (
              delivery_status = N'PROCESSING'
              AND processing_claim_id = @claimId
              AND lease_owner = @leaseOwner
            )
          )
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async markFailedRetryable(input: {
    id: string;
    claimId: string;
    leaseOwner: string;
    errorCode: string;
    errorMessage: string;
    nextAttemptAt: Date | null;
  }): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, input.id)
      .input("claimId", sql.UniqueIdentifier, input.claimId)
      .input("leaseOwner", sql.NVarChar(100), input.leaseOwner)
      .input("errorCode", sql.NVarChar(80), input.errorCode)
      .input("errorMessage", sql.NVarChar(500), input.errorMessage.slice(0, 500))
      .input("nextAttemptAt", sql.DateTime2, input.nextAttemptAt)
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'FAILED',
            lease_owner = NULL,
            lease_expires_at = NULL,
            processing_claim_id = NULL,
            last_error_code = @errorCode,
            last_error_message = @errorMessage,
            next_attempt_at = @nextAttemptAt,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND processing_claim_id = @claimId
          AND lease_owner = @leaseOwner
          AND delivery_status = N'PROCESSING'
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async markFailedFinal(input: {
    id: string;
    claimId: string;
    leaseOwner: string;
    errorCode: string;
    errorMessage: string;
  }): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, input.id)
      .input("claimId", sql.UniqueIdentifier, input.claimId)
      .input("leaseOwner", sql.NVarChar(100), input.leaseOwner)
      .input("errorCode", sql.NVarChar(80), input.errorCode)
      .input("errorMessage", sql.NVarChar(500), input.errorMessage.slice(0, 500))
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'FAILED',
            lease_owner = NULL,
            lease_expires_at = NULL,
            processing_claim_id = NULL,
            next_attempt_at = NULL,
            last_error_code = @errorCode,
            last_error_message = @errorMessage,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND processing_claim_id = @claimId
          AND lease_owner = @leaseOwner
          AND delivery_status = N'PROCESSING'
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async markUncertain(input: {
    id: string;
    claimId: string;
    leaseOwner: string;
    errorCode: string;
    errorMessage: string;
    nextAttemptAt: Date;
  }): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, input.id)
      .input("claimId", sql.UniqueIdentifier, input.claimId)
      .input("leaseOwner", sql.NVarChar(100), input.leaseOwner)
      .input("errorCode", sql.NVarChar(80), input.errorCode)
      .input("errorMessage", sql.NVarChar(500), input.errorMessage.slice(0, 500))
      .input("nextAttemptAt", sql.DateTime2, input.nextAttemptAt)
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'UNCERTAIN',
            lease_owner = NULL,
            lease_expires_at = NULL,
            processing_claim_id = NULL,
            last_error_code = @errorCode,
            last_error_message = @errorMessage,
            next_attempt_at = @nextAttemptAt,
            updated_at = SYSUTCDATETIME()
        WHERE id = @id
          AND processing_claim_id = @claimId
          AND lease_owner = @leaseOwner
          AND delivery_status = N'PROCESSING'
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async isRecipientAuthorizedForFinancialNotification(input: {
    companyId: string;
    recipientEmail: string;
  }): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, input.companyId)
      .input("email", sql.NVarChar(255), input.recipientEmail.trim())
      .query(`
        SELECT TOP 1 1 AS ok
        FROM dbo.user_company_memberships cu
        INNER JOIN dbo.users u ON u.id = cu.user_id AND u.active = 1
        WHERE cu.company_id = @companyId
          AND cu.status = N'ACTIVE'
          AND cu.role IN (N'OWNER', N'ADMIN')
          AND LOWER(LTRIM(RTRIM(u.email))) = LOWER(LTRIM(RTRIM(@email)))
      `);
    return Boolean(result.recordset[0]);
  },

  async listAuthorizedRecipientsForCompany(
    companyId: string,
    transaction?: sql.Transaction,
  ): Promise<Array<{ email: string; role: "OWNER" | "ADMIN" }>> {
    const result = await requestFrom(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT u.email, cu.role
        FROM dbo.user_company_memberships cu
        INNER JOIN dbo.users u ON u.id = cu.user_id AND u.active = 1
        WHERE cu.company_id = @companyId
          AND cu.status = N'ACTIVE'
          AND cu.role IN (N'OWNER', N'ADMIN')
          AND NULLIF(LTRIM(RTRIM(u.email)), N'') IS NOT NULL
      `);
    return (result.recordset as Record<string, unknown>[]).map((row) => ({
      email: String(row.email),
      role: String(row.role) as "OWNER" | "ADMIN",
    }));
  },
};