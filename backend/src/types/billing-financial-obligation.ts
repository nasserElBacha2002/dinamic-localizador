import type sql from "mssql";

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

export type GenerateBillingFinancialObligationInput = {
  companyId: string;
  billingSubscriptionId: string;
  billingSubscriptionTermId: string;
  contractPeriodStart: Date | string;
  contractPeriodEnd: Date | string;
  dueAt: Date | string;
  /** Injectable clock for tests and enlisted flows (defaults to system time). */
  referenceNow?: Date | string;
  /** Only `RECURRING_AUTOMATIC` may use env-configured recovery (caller values are verified, not trusted). */
  generationChannel?: "CHECKOUT" | "RECURRING_AUTOMATIC";
  /**
   * @deprecated Ignored unless generationChannel is RECURRING_AUTOMATIC; must match env exactly.
   */
  recurringRecoveryAuthorizedFrom?: Date | string;
  /** @deprecated Derived from subscription terms; caller override is rejected. */
  contractAnniversaryAnchorDay?: number;
  createdByUserId?: string | null;
  /** Future public registration / checkout flows may enlist an outer transaction. */
  enlistedTransaction?: sql.Transaction;
};

export type GenerateBillingFinancialObligationResult = {
  obligation: BillingFinancialObligation;
  idempotentReplay: boolean;
};

export type ListBillingFinancialObligationsInput = {
  companyId: string;
  billingSubscriptionId?: string;
  dueAtFrom?: Date | string;
  dueAtTo?: Date | string;
  limit?: number;
  offset?: number;
};