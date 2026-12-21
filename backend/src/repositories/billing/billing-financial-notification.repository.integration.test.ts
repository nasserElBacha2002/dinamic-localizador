/**
 * DIN-634 Fase 4 — notification repository + migration 195 trigger (ephemeral SQL only).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { isDatabaseIntegrationEnabled } from "../../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../../test-helpers/ephemeral-billing-exemption-database";
import { billingFinancialNotificationRepository } from "./billing-financial-notification.repository";
import { buildFinancialNotificationDeduplicationKey } from "../../utils/billing/billing-financial-notification-deduplication";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

type Fixture = {
  companyId: string;
  userId: string;
  obligationId: string;
  paymentMovementId: string;
  recipientEmail: string;
};

const claimableScheduleAt = (): Date => new Date(Date.now() - 60_000);

const seedFixture = async (): Promise<Fixture> => {
  const companyId = randomUUID();
  const userId = randomUUID();
  const planId = randomUUID();
  const subscriptionId = randomUUID();
  const termId = randomUUID();
  const obligationId = randomUUID();
  const paymentMovementId = randomUUID();
  const recipientEmail = `bfnd-${randomUUID().slice(0, 8)}@din634.test`;

  const pool = getPool();
  await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("userId", sql.UniqueIdentifier, userId)
    .input("email", sql.NVarChar(255), recipientEmail)
    .query(`
      INSERT INTO dbo.companies (id, name, default_timezone, status)
      VALUES (@companyId, N'DIN634 notification', N'America/Argentina/Buenos_Aires', N'ACTIVE');
      INSERT INTO dbo.users (id, name, email, password_hash, role, active)
      VALUES (@userId, N'Owner', @email, N'hash', N'ADMIN', 1);
      INSERT INTO dbo.user_company_memberships (user_id, company_id, role, status, is_default)
      VALUES (@userId, @companyId, N'OWNER', N'ACTIVE', 1);
    `);

  await pool
    .request()
    .input("planId", sql.UniqueIdentifier, planId)
    .input("code", sql.NVarChar(64), `PLAN-${randomUUID().slice(0, 8).toUpperCase()}`)
    .query(`
      INSERT INTO dbo.billing_plans (id, plan_code, display_name, plan_kind, is_active)
      VALUES (@planId, @code, N'DIN634', N'CUSTOM', 1);
    `);

  await pool
    .request()
    .input("subscriptionId", sql.UniqueIdentifier, subscriptionId)
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("planId", sql.UniqueIdentifier, planId)
    .input("termId", sql.UniqueIdentifier, termId)
    .input("obligationId", sql.UniqueIdentifier, obligationId)
    .input("paymentMovementId", sql.UniqueIdentifier, paymentMovementId)
    .input("userId", sql.UniqueIdentifier, userId)
    .query(`
      INSERT INTO dbo.billing_subscriptions (
        id, company_id, billing_plan_id, subscription_status, effective_from
      )
      VALUES (@subscriptionId, @companyId, @planId, N'ACTIVE', '2030-01-01T00:00:00.000Z');

      INSERT INTO dbo.billing_subscription_terms (
        id, billing_subscription_id, agreed_amount, currency, billing_period,
        price_kind, seat_min, seat_max, effective_from, contract_kind
      )
      VALUES (
        @termId, @subscriptionId, 100.000000, N'USD', N'MONTHLY',
        N'REGULAR', 1, 10, '2030-01-01T00:00:00.000Z', N'STANDARD_PAID'
      );

      INSERT INTO dbo.billing_financial_obligations (
        id, company_id, billing_subscription_id, billing_subscription_term_id,
        contract_period_start, contract_period_end,
        snapshot_agreed_amount, snapshot_currency,
        settlement_agreed_amount, settlement_currency,
        due_at, created_by_user_id
      )
      VALUES (
        @obligationId, @companyId, @subscriptionId, @termId,
        '2030-01-01T00:00:00.000Z', '2030-02-01T00:00:00.000Z',
        100.000000, N'USD', 100.000000, N'USD',
        '2030-02-08T00:00:00.000Z', @userId
      );

      INSERT INTO dbo.billing_financial_transfer_movements (
        id, company_id, billing_financial_obligation_id, movement_kind,
        amount, currency, effective_at, idempotency_key, recorded_by_user_id
      )
      VALUES (
        @paymentMovementId, @companyId, @obligationId, N'PAYMENT',
        50.000000, N'USD', '2030-02-05T12:00:00.000Z',
        CONCAT(N'idem-', CONVERT(NVARCHAR(36), @paymentMovementId)), @userId
      );
    `);

  return { companyId, userId, obligationId, paymentMovementId, recipientEmail };
};

describeEphemeral("billing financial notification repository integration", () => {
  let ephemeral: EphemeralBillingExemptionHandle;

  before(async () => {
    ephemeral = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(ephemeral);
  });

  after(async () => {
    await destroyEphemeralBillingExemptionDatabase(ephemeral);
  });

  it("enqueues with OUTPUT INTO, deduplicates, claims and reactivates obsolete reminders", async () => {
    const fixture = await seedFixture();
    const pool = getPool();
    const deduplicationKey = buildFinancialNotificationDeduplicationKey({
      kind: "NEW_OBLIGATION",
      companyId: fixture.companyId,
      recipientEmail: fixture.recipientEmail,
      billingFinancialObligationId: fixture.obligationId,
    });
    const scheduleAt = claimableScheduleAt();

    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    let insertedId: string;
    try {
      const row = await billingFinancialNotificationRepository.enqueueInTransaction(transaction, {
        companyId: fixture.companyId,
        billingFinancialObligationId: fixture.obligationId,
        notificationKind: "NEW_OBLIGATION",
        recipientEmail: fixture.recipientEmail,
        scheduledAt: scheduleAt,
        deduplicationKey,
      });
      assert.equal(row.deliveryStatus, "PENDING");
      insertedId = row.id;
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    const duplicateTx = new sql.Transaction(pool);
    await duplicateTx.begin();
    const sameKeyRow = await billingFinancialNotificationRepository.enqueueInTransaction(
      duplicateTx,
      {
        companyId: fixture.companyId,
        billingFinancialObligationId: fixture.obligationId,
        notificationKind: "NEW_OBLIGATION",
        recipientEmail: fixture.recipientEmail,
        scheduledAt: scheduleAt,
        deduplicationKey,
      },
    );
    await duplicateTx.commit();
    assert.equal(sameKeyRow.id, insertedId);

    const reminderDedup = buildFinancialNotificationDeduplicationKey({
      kind: "DUE_REMINDER_BEFORE",
      companyId: fixture.companyId,
      recipientEmail: fixture.recipientEmail,
      billingFinancialObligationId: fixture.obligationId,
    });
    const cancelReminderTx = new sql.Transaction(pool);
    await cancelReminderTx.begin();
    const reminder = await billingFinancialNotificationRepository.enqueueInTransaction(
      cancelReminderTx,
      {
        companyId: fixture.companyId,
        billingFinancialObligationId: fixture.obligationId,
        notificationKind: "DUE_REMINDER_BEFORE",
        recipientEmail: fixture.recipientEmail,
        scheduledAt: claimableScheduleAt(),
        deduplicationKey: reminderDedup,
      },
    );
    await cancelReminderTx.commit();
    await pool
      .request()
      .input("id", sql.UniqueIdentifier, reminder.id)
      .query(`
        UPDATE dbo.billing_financial_notification_deliveries
        SET delivery_status = N'CANCELLED',
            last_error_code = N'OBSOLETE_WINDOW',
            last_error_message = N'outside window'
        WHERE id = @id
      `);

    const reactivateReminderTx = new sql.Transaction(pool);
    await reactivateReminderTx.begin();
    const reminderAgain =
      await billingFinancialNotificationRepository.enqueueInTransaction(reactivateReminderTx, {
        companyId: fixture.companyId,
        billingFinancialObligationId: fixture.obligationId,
        notificationKind: "DUE_REMINDER_BEFORE",
        recipientEmail: fixture.recipientEmail,
        scheduledAt: claimableScheduleAt(),
        deduplicationKey: reminderDedup,
      });
    await reactivateReminderTx.commit();
    assert.equal(reminderAgain.deliveryStatus, "PENDING");

    const claimed = await billingFinancialNotificationRepository.claimNextOne(
      `worker-${randomUUID()}`,
      120,
      5,
    );
    assert.ok(claimed);
    assert.equal(claimed.delivery.deliveryStatus, "PROCESSING");
    assert.ok(claimed.claimId);
  });

  it("rejects PAYMENT notification linked to REVERSAL movement with explicit cause", async () => {
    const fixture = await seedFixture();
    const pool = getPool();
    const reversalId = randomUUID();
    const badTx = new sql.Transaction(pool);
    await badTx.begin();
    await badTx
      .request()
      .input("id", sql.UniqueIdentifier, reversalId)
      .input("companyId", sql.UniqueIdentifier, fixture.companyId)
      .input("obligationId", sql.UniqueIdentifier, fixture.obligationId)
      .input("paymentId", sql.UniqueIdentifier, fixture.paymentMovementId)
      .input("userId", sql.UniqueIdentifier, fixture.userId)
      .query(`
        INSERT INTO dbo.billing_financial_transfer_movements (
          id, company_id, billing_financial_obligation_id, movement_kind,
          amount, currency, effective_at, idempotency_key, recorded_by_user_id,
          reversed_movement_id, reversal_reason
        )
        VALUES (
          @id, @companyId, @obligationId, N'REVERSAL',
          50.000000, N'USD', '2030-02-06T12:00:00.000Z',
          CONCAT(N'rev-', CONVERT(NVARCHAR(36), @id)), @userId,
          @paymentId, N'test'
        );
      `);

    const badDedup = buildFinancialNotificationDeduplicationKey({
      kind: "PAYMENT_PARTIAL",
      companyId: fixture.companyId,
      recipientEmail: fixture.recipientEmail,
      billingFinancialObligationId: fixture.obligationId,
      billingFinancialTransferMovementId: reversalId,
    });

    await assert.rejects(
      async () => {
        await billingFinancialNotificationRepository.enqueueInTransaction(badTx, {
          companyId: fixture.companyId,
          billingFinancialObligationId: fixture.obligationId,
          billingFinancialTransferMovementId: reversalId,
          notificationKind: "PAYMENT_PARTIAL",
          recipientEmail: fixture.recipientEmail,
          scheduledAt: claimableScheduleAt(),
          deduplicationKey: badDedup,
        });
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        return message.includes("BILLING_FINANCIAL_NOTIFICATION_MOVEMENT_KIND_MISMATCH");
      },
    );
    await badTx.rollback();
  });

  it("lists only active OWNER and ADMIN memberships as financial recipients", async () => {
    const fixture = await seedFixture();
    const pool = getPool();
    const adminUserId = randomUUID();
    const hrUserId = randomUUID();
    const inactiveUserId = randomUUID();
    const adminEmail = `bfnd-admin-${randomUUID().slice(0, 8)}@din634.test`;
    const hrEmail = `bfnd-hr-${randomUUID().slice(0, 8)}@din634.test`;
    const inactiveEmail = `bfnd-inactive-${randomUUID().slice(0, 8)}@din634.test`;

    await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, fixture.companyId)
      .input("adminUserId", sql.UniqueIdentifier, adminUserId)
      .input("hrUserId", sql.UniqueIdentifier, hrUserId)
      .input("inactiveUserId", sql.UniqueIdentifier, inactiveUserId)
      .input("adminEmail", sql.NVarChar(255), adminEmail)
      .input("hrEmail", sql.NVarChar(255), hrEmail)
      .input("inactiveEmail", sql.NVarChar(255), inactiveEmail)
      .query(`
        INSERT INTO dbo.users (id, name, email, password_hash, role, active)
        VALUES
          (@adminUserId, N'Admin', @adminEmail, N'hash', N'ADMIN', 1),
          (@hrUserId, N'HR', @hrEmail, N'hash', N'ADMIN', 1),
          (@inactiveUserId, N'Inactive', @inactiveEmail, N'hash', N'ADMIN', 1);
        INSERT INTO dbo.user_company_memberships (user_id, company_id, role, status, is_default)
        VALUES
          (@adminUserId, @companyId, N'ADMIN', N'ACTIVE', 0),
          (@hrUserId, @companyId, N'HR', N'ACTIVE', 0),
          (@inactiveUserId, @companyId, N'ADMIN', N'INACTIVE', 0);
      `);

    const recipients =
      await billingFinancialNotificationRepository.listAuthorizedRecipientsForCompany(
        fixture.companyId,
      );
    const emails = recipients.map((row) => row.email.toLowerCase()).sort();
    assert.deepEqual(emails, [adminEmail.toLowerCase(), fixture.recipientEmail.toLowerCase()].sort());

    assert.equal(
      await billingFinancialNotificationRepository.isRecipientAuthorizedForFinancialNotification({
        companyId: fixture.companyId,
        recipientEmail: fixture.recipientEmail,
      }),
      true,
    );
    assert.equal(
      await billingFinancialNotificationRepository.isRecipientAuthorizedForFinancialNotification({
        companyId: fixture.companyId,
        recipientEmail: hrEmail,
      }),
      false,
    );
    assert.equal(
      await billingFinancialNotificationRepository.isRecipientAuthorizedForFinancialNotification({
        companyId: fixture.companyId,
        recipientEmail: inactiveEmail,
      }),
      false,
    );
  });
});