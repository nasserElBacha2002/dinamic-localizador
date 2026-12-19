import sql from "mssql";
import { env } from "../../config/env";
import { BILLING_FINANCIAL_NOTIFICATION_DEFAULT_MAX_ATTEMPTS } from "../../constants/billing-financial-notification";
import type { BillingFinancialNotificationKind } from "../../constants/billing-financial-notification";
import { companyRepository } from "../../repositories/companies/company.repository";
import { billingFinancialNotificationRepository } from "../../repositories/billing/billing-financial-notification.repository";
import { billingFinancialObligationRepository } from "../../repositories/billing/billing-financial-obligation.repository";
import { billingFinancialSuspensionRepository } from "../../repositories/billing/billing-financial-suspension.repository";
import { billingFinancialTransferMovementRepository } from "../../repositories/billing/billing-financial-transfer-movement.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import type { BillingFinancialNotificationDelivery } from "../../types/billing-financial-notification";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";
import { addFinancialAggregateDecimal } from "../../utils/billing/billing-financial-aggregate-arithmetic";
import { deriveBillingFinancialObligationBalance } from "../../utils/billing/billing-financial-balance";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";
import { isCompanyOperationallyActive } from "../../types/company";
import { buildFinancialNotificationDeduplicationKey } from "../../utils/billing/billing-financial-notification-deduplication";
import { classifyFinancialNotificationSmtpResult } from "../../utils/billing/billing-financial-notification-smtp-outcome";
import {
  buildDueReminderBeforeEmail,
  buildDueReminderOnEmail,
  buildNewObligationEmail,
  buildPaidContractConfirmationEmail,
  buildPaymentCompleteEmail,
  buildPaymentPartialEmail,
  buildPaymentReversalEmail,
  buildSuspensionAppliedEmail,
  buildSuspensionProximityEmail,
  buildSuspensionResolvedEmail,
  type FinancialNotificationEmailContext,
} from "../../utils/billing/billing-financial-notification-email";
import { billingFinancialNotificationMetrics } from "../../utils/billing/billing-financial-notification-metrics";
import {
  computeReminderDaysUntilDue,
  isDueReminderBeforeInWindow,
  isDueReminderOnInWindow,
} from "../../utils/billing/billing-financial-notification-reminder-window";
import {
  scheduleDueReminderBeforeAt,
  scheduleDueReminderOnAt,
} from "../../utils/billing/billing-financial-notification-temporal-policy";
import { dedupeFinancialNotificationRecipients } from "../../utils/billing/billing-financial-notification-recipients";
import { evaluateObligationMorosity } from "../../utils/billing/billing-financial-morosity-policy";
import { decimal18_6Equal } from "../../utils/billing/commercial-benefit-decimal";
import { isBillingFinancialSuspensionEnforcementEnabled } from "../../utils/billing/billing-financial-suspension-enforcement";
import { sendEmail } from "../email.service";
import { billingPolicyService } from "./billing-policy.service";

const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;

const sanitizeErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.name.slice(0, 120);
  }
  return "unknown";
};

const computeRetryAt = (attemptCount: number, baseMs: number): Date => {
  const delayMs = Math.min(
    baseMs * Math.pow(2, Math.max(0, attemptCount - 1)),
    MAX_RETRY_DELAY_MS,
  );
  return new Date(Date.now() + delayMs);
};

const shouldSkipReminderForObligation = async (input: {
  companyId: string;
  obligationId: string;
  referenceNow: Date;
}): Promise<boolean> => {
  const obligation = await billingFinancialObligationRepository.findByIdForCompany(
    input.companyId,
    input.obligationId,
  );
  if (!obligation) {
    return true;
  }
  const policy = await billingPolicyService.getCompanyBillingPolicy(input.companyId);
  if (policy.isExempt || !policy.requiresPayment) {
    return true;
  }
  const movements = await billingFinancialTransferMovementRepository.listByCompany(
    input.companyId,
    input.obligationId,
  );
  const balance = deriveBillingFinancialObligationBalance({
    obligation,
    movements,
    referenceNow: input.referenceNow,
  });
  return balance.status === "PAID" || decimal18_6Equal(balance.pendingBalance, "0");
};

const buildEmailContext = async (
  obligation: BillingFinancialObligation,
  delivery: BillingFinancialNotificationDelivery,
): Promise<FinancialNotificationEmailContext> => {
  const company = await companyRepository.findById(obligation.companyId);
  const subscription = await billingSubscriptionRepository.findById(
    obligation.billingSubscriptionId,
  );
  const plan = subscription
    ? await billingPlanRepository.findById(subscription.billingPlanId)
    : null;
  const movements = await billingFinancialTransferMovementRepository.listByCompany(
    obligation.companyId,
    obligation.id,
  );
  const balance = deriveBillingFinancialObligationBalance({
    obligation,
    movements,
    referenceNow: new Date(),
  });

  const useLiveBalance =
    delivery.notificationKind === "DUE_REMINDER_BEFORE" ||
    delivery.notificationKind === "DUE_REMINDER_ON" ||
    delivery.notificationKind === "SUSPENSION_PROXIMITY";

  const context: FinancialNotificationEmailContext = {
    companyName: company?.name ?? "Empresa",
    planName: plan?.displayName ?? null,
    contractPeriodStart: parseContractInstant(obligation.contractPeriodStart),
    contractPeriodEnd: parseContractInstant(obligation.contractPeriodEnd),
    originalAmount: obligation.settlementAgreedAmount,
    currency: obligation.settlementCurrency,
    paidAmount:
      delivery.notificationKind === "PAYMENT_REVERSAL"
        ? null
        : useLiveBalance
          ? balance.netPaidAmount
          : delivery.eventNetPaidAmount ?? balance.netPaidAmount,
    eventMovementAmount: delivery.eventMovementAmount,
    eventNetPaidAmount: useLiveBalance
      ? balance.netPaidAmount
      : delivery.eventNetPaidAmount ?? balance.netPaidAmount,
    pendingBalance: useLiveBalance
      ? balance.pendingBalance
      : delivery.eventPendingBalance ?? balance.pendingBalance,
    dueAt: parseContractInstant(obligation.dueAt),
  };
  return context;
};

const SUSPENSION_EPISODE_NOTIFICATION_KINDS = new Set<BillingFinancialNotificationKind>([
  "SUSPENSION_APPLIED",
  "SUSPENSION_RESOLVED",
]);

const buildSuspensionEpisodeEmailContext = async (
  delivery: BillingFinancialNotificationDelivery,
): Promise<FinancialNotificationEmailContext> => {
  const company = await companyRepository.findById(delivery.companyId);
  const suspensionId = delivery.billingFinancialSuspensionId;
  if (!suspensionId) {
    throw new Error("Missing billingFinancialSuspensionId for suspension notification");
  }
  const history = await billingFinancialSuspensionRepository.listHistoryByCompany(delivery.companyId);
  const episode = history.find((row) => row.id.toUpperCase() === suspensionId.toUpperCase());
  const resolved = delivery.notificationKind === "SUSPENSION_RESOLVED";
  const snapshots = episode?.obligations ?? [];
  const causalMap = new Map<
    string,
    { currency: string; pendingBalance: string; obligationCount: number }
  >();
  for (const row of snapshots) {
    const currency = row.snapshotCurrency;
    const entry = causalMap.get(currency) ?? {
      currency,
      pendingBalance: "0",
      obligationCount: 0,
    };
    entry.obligationCount += 1;
    entry.pendingBalance = addFinancialAggregateDecimal(
      entry.pendingBalance,
      row.snapshotPendingBalance,
    );
    causalMap.set(currency, entry);
  }
  const episodeCausalByCurrency = [...causalMap.values()].sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
  const singleCurrency =
    episodeCausalByCurrency.length === 1 ? episodeCausalByCurrency[0].currency : null;
  return {
    companyName: company?.name ?? "Empresa",
    planName: null,
    originalAmount: null,
    currency: resolved ? null : singleCurrency,
    pendingBalance: null,
    paidAmount: null,
    dueAt: null,
    episodeCausalByCurrency: resolved ? [] : episodeCausalByCurrency,
  };
};

const revalidateSuspensionEpisodeDelivery = async (input: {
  delivery: BillingFinancialNotificationDelivery;
  referenceNow: Date;
}): Promise<string | null> => {
  const suspensionId = input.delivery.billingFinancialSuspensionId;
  if (!suspensionId) {
    return "MISSING_SUSPENSION_EPISODE";
  }
  const history = await billingFinancialSuspensionRepository.listHistoryByCompany(input.delivery.companyId);
  const episode = history.find((row) => row.id.toUpperCase() === suspensionId.toUpperCase());
  if (!episode || episode.companyId.toUpperCase() !== input.delivery.companyId.toUpperCase()) {
    return "SUSPENSION_EPISODE_NOT_FOUND";
  }

  const policy = await billingPolicyService.getCompanyBillingPolicy(input.delivery.companyId);
  const openSuspension =
    await billingFinancialSuspensionRepository.findOpenAutomaticByCompany(input.delivery.companyId);

  if (input.delivery.notificationKind === "SUSPENSION_RESOLVED") {
    if (episode.resolvedAt == null) {
      return "OBSOLETE";
    }
    if (openSuspension && openSuspension.id.toUpperCase() !== episode.id.toUpperCase()) {
      return "OBSOLETE_NEW_SUSPENSION";
    }
    if (policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED") {
      return "OBSOLETE_STILL_RESTRICTED";
    }
    return null;
  }

  if (input.delivery.notificationKind === "SUSPENSION_APPLIED") {
    if (
      policy.isExempt ||
      !policy.requiresPayment ||
      !isBillingFinancialSuspensionEnforcementEnabled()
    ) {
      return "OBSOLETE";
    }
    if (episode.resolvedAt != null) {
      return "OBSOLETE";
    }
    if (!openSuspension || openSuspension.id.toUpperCase() !== episode.id.toUpperCase()) {
      return "OBSOLETE";
    }
    return null;
  }

  return null;
};

const revalidateDeliveryAgainstCurrentState = async (input: {
  delivery: BillingFinancialNotificationDelivery;
  obligation: BillingFinancialObligation;
  referenceNow: Date;
}): Promise<string | null> => {
  if (input.delivery.billingFinancialTransferMovementId) {
    const movements = await billingFinancialTransferMovementRepository.listByCompany(
      input.obligation.companyId,
      input.obligation.id,
    );
    const movementExists = movements.some(
      (row) => row.id === input.delivery.billingFinancialTransferMovementId,
    );
    if (!movementExists) {
      return "STALE_MOVEMENT";
    }
  }
  const movements = await billingFinancialTransferMovementRepository.listByCompany(
    input.obligation.companyId,
    input.obligation.id,
  );
  const balance = deriveBillingFinancialObligationBalance({
    obligation: input.obligation,
    movements,
    referenceNow: input.referenceNow,
  });
  if (
    (input.delivery.notificationKind === "DUE_REMINDER_BEFORE" ||
      input.delivery.notificationKind === "DUE_REMINDER_ON") &&
    (balance.status === "PAID" || decimal18_6Equal(balance.pendingBalance, "0"))
  ) {
    return "OBSOLETE";
  }
  if (input.delivery.notificationKind === "SUSPENSION_PROXIMITY") {
    const policy = await billingPolicyService.getCompanyBillingPolicy(input.obligation.companyId);
    if (
      policy.isExempt ||
      !policy.requiresPayment ||
      !isBillingFinancialSuspensionEnforcementEnabled()
    ) {
      return "OBSOLETE";
    }
    const morosity = evaluateObligationMorosity({
      obligation: input.obligation,
      movements,
      referenceNow: input.referenceNow,
      graceDays: env.BILLING_FINANCIAL_SUSPENSION_GRACE_DAYS,
      proximityLeadDays: env.BILLING_FINANCIAL_SUSPENSION_PROXIMITY_LEAD_DAYS,
    });
    if (morosity.kind !== "proximity") {
      return "OBSOLETE_WINDOW";
    }
  }
  return null;
};

const buildEmailForKind = (
  kind: BillingFinancialNotificationKind,
  context: FinancialNotificationEmailContext,
  at: Date,
): { subject: string; text: string; html: string } => {
  switch (kind) {
    case "PAID_CONTRACT_CONFIRMATION":
      return buildPaidContractConfirmationEmail(context);
    case "NEW_OBLIGATION":
      return buildNewObligationEmail(context);
    case "DUE_REMINDER_BEFORE": {
      const daysUntilDue =
        context.dueAt != null ? computeReminderDaysUntilDue(context.dueAt, at) : null;
      return buildDueReminderBeforeEmail(context, daysUntilDue);
    }
    case "DUE_REMINDER_ON":
      return buildDueReminderOnEmail(context);
    case "PAYMENT_PARTIAL":
      return buildPaymentPartialEmail(context);
    case "PAYMENT_COMPLETE":
      return buildPaymentCompleteEmail(context);
    case "PAYMENT_REVERSAL":
      return buildPaymentReversalEmail(context);
    case "SUSPENSION_PROXIMITY":
      return buildSuspensionProximityEmail(context);
    case "SUSPENSION_APPLIED":
      return buildSuspensionAppliedEmail(context);
    case "SUSPENSION_RESOLVED":
      return buildSuspensionResolvedEmail(context);
    default:
      return buildNewObligationEmail(context);
  }
};

const isReminderInWindow = (
  delivery: BillingFinancialNotificationDelivery,
  obligation: BillingFinancialObligation,
  at: Date,
): boolean => {
  const dueAt = parseContractInstant(obligation.dueAt);
  if (delivery.notificationKind === "DUE_REMINDER_ON") {
    return isDueReminderOnInWindow(dueAt, at);
  }
  if (delivery.notificationKind === "DUE_REMINDER_BEFORE") {
    return isDueReminderBeforeInWindow(dueAt, at, env.BILLING_FINANCIAL_DUE_REMINDER_LEAD_DAYS);
  }
  return true;
};

export const billingFinancialNotificationRuntime = {
  sendEmail,
  isDryRun: () => env.BILLING_FINANCIAL_NOTIFICATION_DRY_RUN,
  maxAttempts: () =>
    env.BILLING_FINANCIAL_NOTIFICATION_MAX_ATTEMPTS ??
    BILLING_FINANCIAL_NOTIFICATION_DEFAULT_MAX_ATTEMPTS,
  leadDays: () => env.BILLING_FINANCIAL_DUE_REMINDER_LEAD_DAYS,
  retryBaseMs: () => env.BILLING_FINANCIAL_NOTIFICATION_RETRY_BASE_MS,
};

export const billingFinancialNotificationService = {
  async enqueueForRecipientsInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      notificationKind: BillingFinancialNotificationKind;
      billingFinancialObligationId?: string | null;
      billingFinancialTransferMovementId?: string | null;
      billingFinancialSuspensionId?: string | null;
      scheduledAt: Date;
      eventMovementAmount?: string | null;
      eventNetPaidAmount?: string | null;
      eventPendingBalance?: string | null;
    },
  ): Promise<void> {
    const recipients = dedupeFinancialNotificationRecipients(
      await billingFinancialNotificationRepository.listAuthorizedRecipientsForCompany(
        input.companyId,
        transaction,
      ),
    );
    for (const recipient of recipients) {
      const deduplicationKey = buildFinancialNotificationDeduplicationKey({
        kind: input.notificationKind,
        companyId: input.companyId,
        recipientEmail: recipient.email,
        billingFinancialObligationId: input.billingFinancialObligationId,
        billingFinancialTransferMovementId: input.billingFinancialTransferMovementId,
        billingFinancialSuspensionId: input.billingFinancialSuspensionId,
      });
      await billingFinancialNotificationRepository.enqueueInTransaction(transaction, {
        companyId: input.companyId,
        billingFinancialObligationId: input.billingFinancialObligationId,
        billingFinancialTransferMovementId: input.billingFinancialTransferMovementId,
        billingFinancialSuspensionId: input.billingFinancialSuspensionId,
        notificationKind: input.notificationKind,
        recipientEmail: recipient.email,
        scheduledAt: input.scheduledAt,
        deduplicationKey,
        eventMovementAmount: input.eventMovementAmount ?? null,
        eventNetPaidAmount: input.eventNetPaidAmount ?? null,
        eventPendingBalance: input.eventPendingBalance ?? null,
      });
      billingFinancialNotificationMetrics.notificationEnqueued({
        companyId: input.companyId,
        kind: input.notificationKind,
      });
    }
  },

  async enqueueObligationLifecycleInTransaction(
    transaction: sql.Transaction,
    input: {
      obligation: BillingFinancialObligation;
      includeNewObligation: boolean;
      referenceNow?: Date;
    },
  ): Promise<void> {
    const now = input.referenceNow ?? new Date();
    const dueAt = parseContractInstant(input.obligation.dueAt);
    if (input.includeNewObligation) {
      await this.enqueueForRecipientsInTransaction(transaction, {
        companyId: input.obligation.companyId,
        notificationKind: "NEW_OBLIGATION",
        billingFinancialObligationId: input.obligation.id,
        scheduledAt: now,
        eventPendingBalance: input.obligation.settlementAgreedAmount,
      });
    }
    const leadDays = billingFinancialNotificationRuntime.leadDays();
    const beforeDue = scheduleDueReminderBeforeAt(dueAt, leadDays);
    if (beforeDue.getTime() > now.getTime()) {
      await this.enqueueForRecipientsInTransaction(transaction, {
        companyId: input.obligation.companyId,
        notificationKind: "DUE_REMINDER_BEFORE",
        billingFinancialObligationId: input.obligation.id,
        scheduledAt: beforeDue,
      });
    }
    await this.enqueueForRecipientsInTransaction(transaction, {
      companyId: input.obligation.companyId,
      notificationKind: "DUE_REMINDER_ON",
      billingFinancialObligationId: input.obligation.id,
      scheduledAt: scheduleDueReminderOnAt(dueAt),
    });
  },

  async enqueuePaidContractConfirmationInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      obligation: BillingFinancialObligation;
      scheduledAt?: Date;
    },
  ): Promise<void> {
    await this.enqueueForRecipientsInTransaction(transaction, {
      companyId: input.companyId,
      notificationKind: "PAID_CONTRACT_CONFIRMATION",
      billingFinancialObligationId: input.obligation.id,
      scheduledAt: input.scheduledAt ?? new Date(),
      eventPendingBalance: input.obligation.settlementAgreedAmount,
    });
    await this.enqueueObligationLifecycleInTransaction(transaction, {
      obligation: input.obligation,
      includeNewObligation: false,
    });
  },

  async enqueuePaymentMovementInTransaction(
    transaction: sql.Transaction,
    input: {
      obligation: BillingFinancialObligation;
      movement: BillingFinancialTransferMovement;
      referenceNow?: Date;
    },
  ): Promise<void> {
    const referenceNow = input.referenceNow ?? new Date();
    const movements = await billingFinancialTransferMovementRepository.listByObligationForUpdate(
      transaction,
      input.obligation.companyId,
      input.obligation.id,
    );
    const balance = deriveBillingFinancialObligationBalance({
      obligation: input.obligation,
      movements,
      referenceNow,
    });
    const kind =
      balance.status === "PAID" || decimal18_6Equal(balance.pendingBalance, "0")
        ? "PAYMENT_COMPLETE"
        : "PAYMENT_PARTIAL";
    if (kind === "PAYMENT_COMPLETE") {
      await billingFinancialNotificationRepository.cancelPendingDueRemindersForObligationInTransaction(
        transaction,
        input.obligation.companyId,
        input.obligation.id,
      );
    }
    await this.enqueueForRecipientsInTransaction(transaction, {
      companyId: input.obligation.companyId,
      notificationKind: kind,
      billingFinancialObligationId: input.obligation.id,
      billingFinancialTransferMovementId: input.movement.id,
      scheduledAt: referenceNow,
      eventMovementAmount: input.movement.amount,
      eventNetPaidAmount: balance.netPaidAmount,
      eventPendingBalance: balance.pendingBalance,
    });
  },

  async enqueueSuspensionProximityInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      billingFinancialObligationId?: string | null;
      scheduledAt: Date;
      eventPendingBalance?: string | null;
    },
  ): Promise<void> {
    await this.enqueueForRecipientsInTransaction(transaction, {
      companyId: input.companyId,
      notificationKind: "SUSPENSION_PROXIMITY",
      billingFinancialObligationId: input.billingFinancialObligationId,
      scheduledAt: input.scheduledAt,
      eventPendingBalance: input.eventPendingBalance ?? null,
    });
  },

  async enqueueSuspensionAppliedInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      billingFinancialSuspensionId: string;
      billingFinancialObligationId?: string | null;
      scheduledAt: Date;
      eventPendingBalance?: string | null;
    },
  ): Promise<void> {
    await this.enqueueForRecipientsInTransaction(transaction, {
      companyId: input.companyId,
      notificationKind: "SUSPENSION_APPLIED",
      billingFinancialSuspensionId: input.billingFinancialSuspensionId,
      billingFinancialObligationId: input.billingFinancialObligationId,
      scheduledAt: input.scheduledAt,
      eventPendingBalance: input.eventPendingBalance ?? null,
    });
  },

  async enqueueSuspensionResolvedInTransaction(
    transaction: sql.Transaction,
    input: {
      companyId: string;
      billingFinancialSuspensionId: string;
      billingFinancialObligationId?: string | null;
      scheduledAt: Date;
      eventPendingBalance?: string | null;
    },
  ): Promise<void> {
    await this.enqueueForRecipientsInTransaction(transaction, {
      companyId: input.companyId,
      notificationKind: "SUSPENSION_RESOLVED",
      billingFinancialSuspensionId: input.billingFinancialSuspensionId,
      billingFinancialObligationId: input.billingFinancialObligationId,
      scheduledAt: input.scheduledAt,
      eventPendingBalance: input.eventPendingBalance ?? null,
    });
  },

  async enqueueReversalInTransaction(
    transaction: sql.Transaction,
    input: {
      obligation: BillingFinancialObligation;
      reversalMovement: BillingFinancialTransferMovement;
      referenceNow?: Date;
    },
  ): Promise<void> {
    const referenceNow = input.referenceNow ?? new Date();
    const movements = await billingFinancialTransferMovementRepository.listByObligationForUpdate(
      transaction,
      input.obligation.companyId,
      input.obligation.id,
    );
    const balance = deriveBillingFinancialObligationBalance({
      obligation: input.obligation,
      movements,
      referenceNow,
    });
    await this.enqueueForRecipientsInTransaction(transaction, {
      companyId: input.obligation.companyId,
      notificationKind: "PAYMENT_REVERSAL",
      billingFinancialObligationId: input.obligation.id,
      billingFinancialTransferMovementId: input.reversalMovement.id,
      scheduledAt: referenceNow,
      eventMovementAmount: input.reversalMovement.amount,
      eventNetPaidAmount: balance.netPaidAmount,
      eventPendingBalance: balance.pendingBalance,
    });
    if (!decimal18_6Equal(balance.pendingBalance, "0")) {
      await this.enqueueObligationLifecycleInTransaction(transaction, {
        obligation: input.obligation,
        includeNewObligation: false,
        referenceNow,
      });
    }
  },

  async processDueDeliveries(at: Date = new Date()): Promise<Record<string, number>> {
    const counts = {
      sent: 0,
      cancelled: 0,
      failed: 0,
      dryRun: 0,
      retries: 0,
      uncertain: 0,
      stale: 0,
    };
    if (billingFinancialNotificationRuntime.isDryRun()) {
      billingFinancialNotificationMetrics.notificationRunCompleted(counts);
      return counts;
    }

    const maxAttempts = billingFinancialNotificationRuntime.maxAttempts();
    const recovered = await billingFinancialNotificationRepository.recoverExpiredLeases(
      50,
      maxAttempts,
    );
    if (recovered > 0) {
      counts.retries += recovered;
    }

    const workerId = `financial-notification-${process.pid}`;
    const leaseSeconds = Math.ceil(env.BILLING_FINANCIAL_NOTIFICATION_LEASE_MS / 1000);
    const batchSize = env.BILLING_FINANCIAL_NOTIFICATION_BATCH_SIZE;

    for (let i = 0; i < batchSize; i += 1) {
      const claimed = await billingFinancialNotificationRepository.claimNextOne(
        workerId,
        leaseSeconds,
        maxAttempts,
      );
      if (!claimed) {
        break;
      }
      const { delivery, claimId, leaseOwner } = claimed;

      try {
      const failDelivery = async (
        outcome: "failed" | "uncertain" | "retry",
        errorCode: string,
        errorMessage: string,
      ): Promise<void> => {
        if (delivery.attemptCount >= maxAttempts) {
          const updated = await billingFinancialNotificationRepository.markFailedFinal({
            id: delivery.id,
            claimId,
            leaseOwner,
            errorCode,
            errorMessage,
          });
          if (!updated) {
            counts.stale += 1;
            return;
          }
          counts.failed += 1;
          return;
        }
        if (outcome === "uncertain") {
          const updated = await billingFinancialNotificationRepository.markUncertain({
            id: delivery.id,
            claimId,
            leaseOwner,
            errorCode,
            errorMessage,
            nextAttemptAt: computeRetryAt(
              delivery.attemptCount,
              billingFinancialNotificationRuntime.retryBaseMs(),
            ),
          });
          if (!updated) {
            counts.stale += 1;
            return;
          }
          counts.uncertain += 1;
          return;
        }
        const updated = await billingFinancialNotificationRepository.markFailedRetryable({
          id: delivery.id,
          claimId,
          leaseOwner,
          errorCode,
          errorMessage,
          nextAttemptAt: computeRetryAt(
            delivery.attemptCount,
            billingFinancialNotificationRuntime.retryBaseMs(),
          ),
        });
        if (!updated) {
          counts.stale += 1;
          return;
        }
        counts.retries += 1;
      };

      const cancelDelivery = async (errorCode: string, errorMessage: string): Promise<void> => {
        const updated = await billingFinancialNotificationRepository.markCancelled({
          id: delivery.id,
          claimId,
          leaseOwner,
          errorCode,
          errorMessage,
        });
        if (!updated) {
          counts.stale += 1;
          return;
        }
        counts.cancelled += 1;
      };

      if (
        !(await billingFinancialNotificationRepository.isRecipientAuthorizedForFinancialNotification(
          {
            companyId: delivery.companyId,
            recipientEmail: delivery.recipientEmail,
          },
        ))
      ) {
        await cancelDelivery("RECIPIENT_UNAUTHORIZED", "Recipient no longer authorized");
        continue;
      }

      const suspensionEpisodeKind = SUSPENSION_EPISODE_NOTIFICATION_KINDS.has(
        delivery.notificationKind,
      );

      let obligation: BillingFinancialObligation | null = null;
      if (delivery.billingFinancialObligationId) {
        obligation = await billingFinancialObligationRepository.findByIdForCompany(
          delivery.companyId,
          delivery.billingFinancialObligationId,
        );
        if (!obligation && !suspensionEpisodeKind) {
          await cancelDelivery("OBLIGATION_NOT_FOUND", "Obligation not found");
          continue;
        }
      } else if (!suspensionEpisodeKind) {
        await cancelDelivery("MISSING_OBLIGATION", "Missing obligation reference");
        continue;
      } else if (!delivery.billingFinancialSuspensionId) {
        await cancelDelivery("MISSING_SUSPENSION_EPISODE", "Missing suspension episode reference");
        continue;
      }

      if (obligation) {
        if (
          delivery.notificationKind === "DUE_REMINDER_BEFORE" ||
          delivery.notificationKind === "DUE_REMINDER_ON"
        ) {
          if (!isReminderInWindow(delivery, obligation, at)) {
            await cancelDelivery("OBSOLETE_WINDOW", "Reminder outside delivery window");
            continue;
          }
          if (
            await shouldSkipReminderForObligation({
              companyId: delivery.companyId,
              obligationId: delivery.billingFinancialObligationId!,
              referenceNow: at,
            })
          ) {
            await cancelDelivery("OBSOLETE", "Obligation already settled or not billable");
            continue;
          }
        }

        const staleReason = await revalidateDeliveryAgainstCurrentState({
          delivery,
          obligation,
          referenceNow: at,
        });
        if (staleReason) {
          await cancelDelivery(staleReason, "Delivery no longer applicable");
          continue;
        }
      }

      if (suspensionEpisodeKind) {
        const episodeStale = await revalidateSuspensionEpisodeDelivery({
          delivery,
          referenceNow: at,
        });
        if (episodeStale) {
          await cancelDelivery(episodeStale, "Suspension episode no longer applicable");
          continue;
        }
      }

      let email: { subject: string; text: string; html: string };
      try {
        const context = suspensionEpisodeKind
          ? await buildSuspensionEpisodeEmailContext(delivery)
          : obligation
            ? await buildEmailContext(obligation, delivery)
            : await buildSuspensionEpisodeEmailContext(delivery);
        if (delivery.notificationKind === "SUSPENSION_RESOLVED") {
          const policy = await billingPolicyService.getCompanyBillingPolicy(delivery.companyId);
          const company = await companyRepository.findById(delivery.companyId);
          const openSuspension =
            await billingFinancialSuspensionRepository.findOpenAutomaticByCompany(
              delivery.companyId,
            );
          const administrativeBlock =
            company != null && !isCompanyOperationallyActive(company.status);
          email = buildSuspensionResolvedEmail(context, {
            otherOperationalRestrictionsRemain:
              policy.commercialModality === "TRIAL_EXPIRED_READ_ONLY" ||
              policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY" ||
              policy.operationalRestriction === "FINANCIAL_PAYMENT_SUSPENDED" ||
              policy.operationalRestriction !== "NONE" ||
              openSuspension != null ||
              administrativeBlock,
          });
        } else {
          email = buildEmailForKind(delivery.notificationKind, context, at);
        }
      } catch (error) {
        await failDelivery("retry", "EMAIL_PREP_FAILED", sanitizeErrorMessage(error));
        continue;
      }

      const smtpLeaseSeconds = Math.max(
        leaseSeconds,
        Math.ceil(
          (env.SMTP_CONNECTION_TIMEOUT_MS + env.SMTP_SOCKET_TIMEOUT_MS) / 1000,
        ) + 15,
      );
      if (
        !(await billingFinancialNotificationRepository.renewProcessingLease({
          id: delivery.id,
          claimId,
          leaseOwner,
          leaseSeconds: smtpLeaseSeconds,
        }))
      ) {
        counts.stale += 1;
        continue;
      }

      try {
        const result = await billingFinancialNotificationRuntime.sendEmail({
          to: delivery.recipientEmail,
          subject: email.subject,
          text: email.text,
          html: email.html,
        });
        const outcome = classifyFinancialNotificationSmtpResult(result);
        if (outcome.kind === "accepted") {
          const updated = await billingFinancialNotificationRepository.markSent({
            id: delivery.id,
            claimId,
            leaseOwner,
            emailTransport: outcome.result.transport ?? null,
            emailMessageId: outcome.result.messageId ?? null,
          });
          if (!updated) {
            counts.stale += 1;
            continue;
          }
          billingFinancialNotificationMetrics.notificationSent({
            companyId: delivery.companyId,
            kind: delivery.notificationKind,
          });
          counts.sent += 1;
          continue;
        }
        if (outcome.kind === "rejected_definitive") {
          const updated = await billingFinancialNotificationRepository.markFailedFinal({
            id: delivery.id,
            claimId,
            leaseOwner,
            errorCode: outcome.result.publicErrorCode ?? "SMTP_DEFINITIVE",
            errorMessage: "SMTP transport unavailable",
          });
          if (!updated) {
            counts.stale += 1;
            continue;
          }
          counts.failed += 1;
          continue;
        }
        if (outcome.kind === "rejected_transient") {
          await failDelivery(
            "retry",
            outcome.result.publicErrorCode ?? "SMTP_TRANSIENT",
            "SMTP transient rejection",
          );
        }
      } catch (error) {
        await failDelivery("uncertain", "SMTP_UNCERTAIN", sanitizeErrorMessage(error));
      }
      } catch (error) {
        await billingFinancialNotificationRepository.markUncertain({
          id: delivery.id,
          claimId,
          leaseOwner,
          errorCode: "DELIVERY_PROCESSING_ERROR",
          errorMessage: sanitizeErrorMessage(error),
          nextAttemptAt: computeRetryAt(
            delivery.attemptCount,
            billingFinancialNotificationRuntime.retryBaseMs(),
          ),
        }).catch(() => undefined);
        counts.uncertain += 1;
      }
    }

    billingFinancialNotificationMetrics.notificationRunCompleted(counts);
    return counts;
  },
};