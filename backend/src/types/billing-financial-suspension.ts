import type {
  BillingFinancialSuspensionCause,
  BillingFinancialSuspensionOrigin,
  BillingFinancialSuspensionResolutionCause,
} from "../constants/billing-financial-suspension";

export type BillingFinancialSuspension = {
  id: string;
  companyId: string;
  suspensionCause: BillingFinancialSuspensionCause;
  origin: BillingFinancialSuspensionOrigin;
  startedAt: string;
  resolvedAt: string | null;
  resolutionCause: BillingFinancialSuspensionResolutionCause | null;
  adminActorUserId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BillingFinancialSuspensionObligationSnapshot = {
  suspensionId: string;
  companyId: string;
  obligationId: string;
  snapshotPendingBalance: string;
  snapshotCurrency: string;
  snapshotDueAt: string;
};

export type BillingFinancialSuspensionWithObligations = BillingFinancialSuspension & {
  obligations: BillingFinancialSuspensionObligationSnapshot[];
};

export type CompanyFinancialSuspensionHistory = {
  active: BillingFinancialSuspensionWithObligations | null;
  history: BillingFinancialSuspensionWithObligations[];
};

export type FinancialSuspensionPublicView = {
  active: boolean;
  startedAt: string | null;
};

export type FinancialSuspensionDetailedView = FinancialSuspensionPublicView & {
  obligations: Array<{
    obligationId: string;
    pendingBalance: string;
    currency: string;
    dueAt: string;
  }>;
};