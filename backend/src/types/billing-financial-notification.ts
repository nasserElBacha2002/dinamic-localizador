import type {
  BillingFinancialNotificationKind,
  BillingFinancialNotificationStatus,
} from "../constants/billing-financial-notification";

export type BillingFinancialNotificationDelivery = {
  id: string;
  companyId: string;
  billingFinancialObligationId: string | null;
  billingFinancialSuspensionId: string | null;
  billingFinancialTransferMovementId: string | null;
  notificationKind: BillingFinancialNotificationKind;
  recipientEmail: string;
  scheduledAt: string;
  deliveryStatus: BillingFinancialNotificationStatus;
  attemptCount: number;
  nextAttemptAt: string | null;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  processingClaimId: string | null;
  sentAt: string | null;
  deduplicationKey: string;
  eventMovementAmount: string | null;
  eventNetPaidAmount: string | null;
  eventPendingBalance: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  emailTransport: string | null;
  emailMessageId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ClaimedBillingFinancialNotificationDelivery = {
  delivery: BillingFinancialNotificationDelivery;
  claimId: string;
  leaseOwner: string;
};