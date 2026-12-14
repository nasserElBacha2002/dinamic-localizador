import type { BillingSubscriptionTerm } from "./billing-company-commercial";

export type BillingFinancialSuspensionObligationSnapshot = {
  suspensionId: string;
  companyId: string;
  obligationId: string;
  snapshotPendingBalance: string;
  snapshotCurrency: string;
  snapshotDueAt: string;
};

export type BillingFinancialSuspensionRecord = {
  id: string;
  companyId: string;
  suspensionCause: "AUTOMATIC_DELINQUENCY";
  origin: "AUTOMATIC_SYSTEM" | "ADMIN_MANUAL";
  startedAt: string;
  resolvedAt: string | null;
  resolutionCause: "AUTOMATIC_DEBT_CLEARED" | "ADMIN_MANUAL" | null;
  adminActorUserId: string | null;
  createdAt: string;
  updatedAt: string;
  obligations: BillingFinancialSuspensionObligationSnapshot[];
};

export type CompanyFinancialSuspensionHistory = {
  active: BillingFinancialSuspensionRecord | null;
  history: BillingFinancialSuspensionRecord[];
};

export type BillingFinancialObligationStatus = "PENDING" | "PARTIAL" | "PAID" | "OVERDUE";

export type BillingFinancialObligation = {
  id: string;
  companyId: string;
  billingSubscriptionId: string;
  billingSubscriptionTermId: string;
  contractPeriodStart: string;
  contractPeriodEnd: string;
  snapshotAgreedAmount: string;
  snapshotCurrency: string;
  dueAt: string;
  createdByUserId: string | null;
  createdAt: string;
};

export type BillingFinancialObligationListItem = {
  companyId: string;
  companyName: string;
  obligation: BillingFinancialObligation;
  originalAmount: string;
  netPaidAmount: string;
  pendingBalance: string;
  currency: string;
  dueAt: string;
  status: BillingFinancialObligationStatus;
  isOverdue: boolean;
};

export type BillingFinancialObligationListResult = {
  items: BillingFinancialObligationListItem[];
  total: number;
  limit: number;
  offset: number;
};

export type BillingFinancialObligationBalance = {
  obligationId: string;
  currency: string;
  originalAmount: string;
  totalPayments: string;
  totalReversals: string;
  netPaidAmount: string;
  pendingBalance: string;
  dueAt: string;
  isOverdue: boolean;
  status: BillingFinancialObligationStatus;
};

export type BillingFinancialMovement = {
  id: string;
  companyId: string;
  billingFinancialObligationId: string;
  movementKind: "PAYMENT" | "REVERSAL";
  amount: string;
  currency: string;
  effectiveAt: string;
  bankTransferReference: string | null;
  notes: string | null;
  idempotencyKey: string;
  reversedMovementId: string | null;
  reversalReason: string | null;
  recordedByUserId: string;
  createdAt: string;
  recordedByUserName: string | null;
  recordedByUserEmail: string | null;
  reversalMovementId: string | null;
  isReversed: boolean;
  reversedPayment: {
    id: string;
    amount: string;
    currency: string;
    effectiveAt: string;
    bankTransferReference: string | null;
  } | null;
};

export type BillingFinancialObligationDetail = {
  companyId: string;
  companyName: string;
  obligation: BillingFinancialObligation;
  balance: BillingFinancialObligationBalance;
  movements: BillingFinancialMovement[];
  contractualTermsHistory: BillingSubscriptionTerm[];
};

export type BillingFinancialSummaryByCurrency = {
  currency: string;
  obligationCount: number;
  totalOriginalAmount: string;
  totalNetPaidAmount: string;
  totalPendingBalance: string;
  totalOverduePendingBalance: string;
  statusCounts: Record<BillingFinancialObligationStatus, number>;
};

export type BillingFinancialCompanySummary = {
  companyId: string;
  companyName: string;
  byCurrency: BillingFinancialSummaryByCurrency[];
};

export type ListFinancialObligationsQuery = {
  companyId?: string;
  currency?: string;
  status?: BillingFinancialObligationStatus;
  dueAtFrom?: string;
  dueAtTo?: string;
  limit?: number;
  offset?: number;
};

export type RegisterFinancialPaymentInput = {
  amount: string;
  currency: string;
  effectiveAt: string;
  bankTransferReference?: string | null;
  notes?: string | null;
  idempotencyKey: string;
};

export type RegisterFinancialReversalInput = {
  reversalReason: string;
  idempotencyKey: string;
};

export type RegisterFinancialPaymentResult = {
  movement: BillingFinancialMovement;
  balance: BillingFinancialObligationBalance;
  idempotentReplay: boolean;
};

export type RegisterFinancialReversalResult = {
  movement: BillingFinancialMovement;
  balance: BillingFinancialObligationBalance;
  idempotentReplay: boolean;
};