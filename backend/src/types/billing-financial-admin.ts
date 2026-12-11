import type { BillingFinancialObligation } from "./billing-financial-obligation";
import type {
  BillingFinancialObligationBalance,
  BillingFinancialObligationStatus,
  BillingFinancialTransferMovement,
} from "./billing-financial-transfer-movement";
import type { BillingSubscriptionTerm } from "./billing-subscription";

export type BillingFinancialAdminObligationListItem = {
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

export type BillingFinancialAdminObligationListResult = {
  items: BillingFinancialAdminObligationListItem[];
  total: number;
  limit: number;
  offset: number;
};

export type BillingFinancialAdminReversedPaymentSummary = {
  id: string;
  amount: string;
  currency: string;
  effectiveAt: string;
  bankTransferReference: string | null;
};

export type BillingFinancialAdminMovementView = BillingFinancialTransferMovement & {
  recordedByUserName: string | null;
  recordedByUserEmail: string | null;
  reversalMovementId: string | null;
  isReversed: boolean;
  reversedPayment: BillingFinancialAdminReversedPaymentSummary | null;
};

export type BillingFinancialAdminObligationDetail = {
  companyId: string;
  companyName: string;
  obligation: BillingFinancialObligation;
  balance: BillingFinancialObligationBalance;
  movements: BillingFinancialAdminMovementView[];
  contractualTermsHistory: BillingSubscriptionTerm[];
};

export type BillingFinancialAdminSummaryByCurrency = {
  currency: string;
  obligationCount: number;
  totalOriginalAmount: string;
  totalNetPaidAmount: string;
  totalPendingBalance: string;
  totalOverduePendingBalance: string;
  statusCounts: Record<BillingFinancialObligationStatus, number>;
};

export type BillingFinancialAdminCompanySummary = {
  companyId: string;
  companyName: string;
  byCurrency: BillingFinancialAdminSummaryByCurrency[];
};

export type RegisterBillingFinancialAdminPaymentResult = {
  movement: BillingFinancialTransferMovement;
  balance: BillingFinancialObligationBalance;
  idempotentReplay: boolean;
};

export type RegisterBillingFinancialAdminReversalResult = {
  movement: BillingFinancialTransferMovement;
  balance: BillingFinancialObligationBalance;
  idempotentReplay: boolean;
};