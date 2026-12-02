import sql from "mssql";
import { getPool } from "../../database/connection";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";

export type TrialReminderKind = "BEFORE_EXPIRY" | "ON_EXPIRY";

export type TrialReminderCandidate = {
  companyId: string;
  companyName: string;
  termId: string;
  trialEndsAt: Date;
  ownerEmail: string;
};

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

export const billingTrialReminderRepository = {
  async listActiveTrialReminderCandidates(at: Date): Promise<TrialReminderCandidate[]> {
    const result = await getPool()
      .request()
      .input("at", sql.DateTime2, at)
      .query(`
        SELECT
          c.id AS company_id,
          c.name AS company_name,
          t.id AS term_id,
          t.effective_to AS trial_ends_at,
          u.email AS owner_email
        FROM dbo.billing_subscription_terms t
        INNER JOIN dbo.billing_subscriptions s ON s.id = t.billing_subscription_id
        INNER JOIN dbo.companies c ON c.id = s.company_id
        INNER JOIN dbo.company_users cu
          ON cu.company_id = c.id
         AND cu.role = N'OWNER'
         AND cu.status = N'ACTIVE'
        INNER JOIN dbo.users u ON u.id = cu.user_id AND u.active = 1
        WHERE t.contract_kind = N'STANDARD_TRIAL'
          AND t.cancelled_at IS NULL
          AND t.effective_to IS NOT NULL
          AND s.subscription_status = N'ACTIVE'
          AND s.ended_at IS NULL
          AND t.effective_from <= @at
          AND t.effective_to > @at
          AND c.status = N'ACTIVE'
      `);
    return (result.recordset as Record<string, unknown>[]).map((row) => ({
      companyId: String(row.company_id),
      companyName: String(row.company_name),
      termId: String(row.term_id),
      trialEndsAt: new Date(row.trial_ends_at as Date | string),
      ownerEmail: String(row.owner_email),
    }));
  },

  async listRecentlyExpiredTrialCandidates(
    at: Date,
    lookbackHours: number,
  ): Promise<TrialReminderCandidate[]> {
    const result = await getPool()
      .request()
      .input("at", sql.DateTime2, at)
      .input("lookbackHours", sql.Int, lookbackHours)
      .query(`
        SELECT
          c.id AS company_id,
          c.name AS company_name,
          t.id AS term_id,
          t.effective_to AS trial_ends_at,
          u.email AS owner_email
        FROM dbo.billing_subscription_terms t
        INNER JOIN dbo.billing_subscriptions s ON s.id = t.billing_subscription_id
        INNER JOIN dbo.companies c ON c.id = s.company_id
        INNER JOIN dbo.company_users cu
          ON cu.company_id = c.id
         AND cu.role = N'OWNER'
         AND cu.status = N'ACTIVE'
        INNER JOIN dbo.users u ON u.id = cu.user_id AND u.active = 1
        WHERE t.contract_kind = N'STANDARD_TRIAL'
          AND t.cancelled_at IS NULL
          AND t.effective_to IS NOT NULL
          AND t.effective_to <= @at
          AND t.effective_to >= DATEADD(HOUR, -@lookbackHours, @at)
          AND c.status = N'ACTIVE'
      `);
    return (result.recordset as Record<string, unknown>[]).map((row) => ({
      companyId: String(row.company_id),
      companyName: String(row.company_name),
      termId: String(row.term_id),
      trialEndsAt: new Date(row.trial_ends_at as Date | string),
      ownerEmail: String(row.owner_email),
    }));
  },

  buildDeduplicationKey(input: {
    companyId: string;
    termId: string;
    kind: TrialReminderKind;
    trialEndsAt: Date;
  }): string {
    const endsMs = input.trialEndsAt.getTime();
    return `trial-reminder:${input.kind}:${input.companyId.toLowerCase()}:${input.termId.toLowerCase()}:${endsMs}`;
  },

  async tryReserveDelivery(input: {
    companyId: string;
    termId: string;
    kind: TrialReminderKind;
    trialEndsAt: Date;
    recipientEmail: string;
    deduplicationKey: string;
  }): Promise<"reserved" | "exists"> {
    try {
      await getPool()
        .request()
        .input("companyId", sql.UniqueIdentifier, input.companyId)
        .input("termId", sql.UniqueIdentifier, input.termId)
        .input("kind", sql.NVarChar(40), input.kind)
        .input("trialEndsAt", sql.DateTime2, input.trialEndsAt)
        .input("recipientEmail", sql.NVarChar(255), input.recipientEmail)
        .input("deduplicationKey", sql.NVarChar(200), input.deduplicationKey)
        .query(`
          INSERT INTO dbo.billing_trial_reminder_deliveries (
            company_id,
            billing_subscription_term_id,
            reminder_kind,
            trial_ends_at,
            recipient_email,
            deduplication_key,
            delivery_status
          )
          VALUES (
            @companyId,
            @termId,
            @kind,
            @trialEndsAt,
            @recipientEmail,
            @deduplicationKey,
            N'RESERVED'
          )
        `);
      return "reserved";
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return "exists";
      }
      throw error;
    }
  },

  async markDeliverySent(input: {
    deduplicationKey: string;
    emailTransport: string;
    emailMessageId: string | null;
  }): Promise<void> {
    await getPool()
      .request()
      .input("deduplicationKey", sql.NVarChar(200), input.deduplicationKey)
      .input("emailTransport", sql.NVarChar(20), input.emailTransport)
      .input("emailMessageId", sql.NVarChar(255), input.emailMessageId)
      .query(`
        UPDATE dbo.billing_trial_reminder_deliveries
        SET
          delivery_status = N'SENT',
          email_transport = @emailTransport,
          email_message_id = @emailMessageId
        WHERE deduplication_key = @deduplicationKey
          AND delivery_status = N'RESERVED'
      `);
  },

  async markDeliveryUncertain(input: {
    deduplicationKey: string;
    emailTransport: string | null;
  }): Promise<void> {
    await getPool()
      .request()
      .input("deduplicationKey", sql.NVarChar(200), input.deduplicationKey)
      .input("emailTransport", sql.NVarChar(20), input.emailTransport)
      .query(`
        UPDATE dbo.billing_trial_reminder_deliveries
        SET
          delivery_status = N'UNCERTAIN',
          email_transport = @emailTransport
        WHERE deduplication_key = @deduplicationKey
          AND delivery_status = N'RESERVED'
      `);
  },

  async releaseDeliveryReservation(deduplicationKey: string): Promise<void> {
    await getPool()
      .request()
      .input("deduplicationKey", sql.NVarChar(200), deduplicationKey)
      .query(`
        DELETE FROM dbo.billing_trial_reminder_deliveries
        WHERE deduplication_key = @deduplicationKey
          AND delivery_status = N'RESERVED'
      `);
  },

  async hasDelivery(deduplicationKey: string): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("deduplicationKey", sql.NVarChar(200), deduplicationKey)
      .query(`
        SELECT 1 AS found
        WHERE EXISTS (
          SELECT 1
          FROM dbo.billing_trial_reminder_deliveries
          WHERE deduplication_key = @deduplicationKey
        )
      `);
    return Boolean(result.recordset[0]);
  },

  trialEndsAtIso: toIso,
};