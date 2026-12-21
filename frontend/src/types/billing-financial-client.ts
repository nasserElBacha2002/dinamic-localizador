import type { BillingFinancialObligationStatus } from "./billing-financial-admin";
import type {
  FinancialSuspensionDetailedView,
  FinancialSuspensionPublicView,
} from "./billing-company-commercial";

export type { FinancialSuspensionDetailedView, FinancialSuspensionPublicView };

export type BillingFinancialClientObligation = {
  id: string;
  companyId: string;
  billingSubscriptionId: string;
  billingSubscriptionTermId: string;
  contractPeriodStart: string;
  contractPeriodEnd: string;
  snapshotAgreedAmount: string;
  snapshotCurrency: string;
  dueAt: string;
  createdAt: string;
};

export type BillingFinancialClientObligationListItem = {
  obligation: BillingFinancialClientObligation;
  originalAmount: string;
  netPaidAmount: string;
  pendingBalance: string;
  currency: string;
  dueAt: string;
  status: BillingFinancialObligationStatus;
  isOverdue: boolean;
};

export type BillingFinancialClientObligationListResult = {
  items: BillingFinancialClientObligationListItem[];
  total: number;
  limit: number;
  offset: number;
};

export type BillingFinancialClientMovementView = {
  id: string;
  movementKind: "PAYMENT" | "REVERSAL";
  amount: string;
  currency: string;
  effectiveAt: string;
  bankTransferReference: string | null;
  reversalMovementId: string | null;
  isReversed: boolean;
};

export type BillingFinancialClientObligationDetail = {
  obligation: BillingFinancialClientObligation;
  balance: {
    originalAmount: string;
    netPaidAmount: string;
    pendingBalance: string;
    currency: string;
    dueAt: string;
    status: BillingFinancialObligationStatus;
    isOverdue: boolean;
  };
  movements: BillingFinancialClientMovementView[];
};

export type BillingFinancialClientSummaryByCurrency = {
  currency: string;
  obligationCount: number;
  totalOriginalAmount: string;
  totalNetPaidAmount: string;
  totalPendingBalance: string;
  totalOverduePendingBalance: string;
  nextFutureDueAt: string | null;
  earliestOverdueDueAt: string | null;
  statusCounts: Record<BillingFinancialObligationStatus, number>;
};

export type BillingFinancialClientContractSummary = {
  planDisplayName: string | null;
  tierDisplayName: string | null;
  agreedAmount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  commercialBenefitKind: string | null;
};

export type BillingFinancialClientPromotionPortalSummary = {
  promotionDisplayName: string | null;
  promotionCode: string | null;
  adhesionStatus: string | null;
  acceptanceRequired: boolean;
  acceptanceRecorded: boolean;
};

export type BillingFinancialClientCompanySummary = {
  companyId: string;
  byCurrency: BillingFinancialClientSummaryByCurrency[];
  contractSummary: BillingFinancialClientContractSummary | null;
  promotionSummary?: BillingFinancialClientPromotionPortalSummary | null;
};

export type BillingFinancialBankInstructions = {
  currency: string;
  holderName: string;
  bankName: string;
  accountType: string;
  accountNumber: string;
  alias: string | null;
  additionalInstructions: string | null;
};

export type BillingFinancialBankInstructionsList = {
  accounts: BillingFinancialBankInstructions[];
};

export type CompanyFinancialDebtAlert = {
  obligationId: string;
  pendingBalance: string;
  currency: string;
  dueAt: string;
  status: BillingFinancialObligationStatus;
  isOverdue: boolean;
};