import type sql from "mssql";

export type BillingFinancialTransferMovementKind = "PAYMENT" | "REVERSAL";

export type BillingFinancialTransferMovement = {
  id: string;
  companyId: string;
  billingFinancialObligationId: string;
  movementKind: BillingFinancialTransferMovementKind;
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
};

export type BillingFinancialObligationStatus =
  | "PENDING"
  | "PARTIAL"
  | "PAID"
  | "OVERDUE";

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

export type RegisterBillingFinancialPaymentInput = {
  companyId: string;
  billingFinancialObligationId: string;
  amount: string;
  currency: string;
  effectiveAt: Date | string;
  bankTransferReference?: string | null;
  notes?: string | null;
  idempotencyKey: string;
  recordedByUserId: string;
  referenceNow?: Date | string;
  enlistedTransaction?: sql.Transaction;
};

export type RegisterBillingFinancialReversalInput = {
  companyId: string;
  billingFinancialObligationId: string;
  paymentMovementId: string;
  reversalReason: string;
  idempotencyKey: string;
  recordedByUserId: string;
  referenceNow?: Date | string;
  enlistedTransaction?: sql.Transaction;
};

export type RegisterBillingFinancialMovementResult = {
  movement: BillingFinancialTransferMovement;
  idempotentReplay: boolean;
};

export type CompanyFinancialSummaryByCurrency = {
  currency: string;
  obligationCount: number;
  totalOriginalAmount: string;
  totalNetPaidAmount: string;
  totalPendingBalance: string;
  statusCounts: Record<BillingFinancialObligationStatus, number>;
};