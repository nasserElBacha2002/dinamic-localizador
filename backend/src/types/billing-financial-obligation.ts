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
  allowRetroactive?: boolean;
  /** Injectable clock for tests and enlisted flows (defaults to system time). */
  referenceNow?: Date | string;
  createdByUserId?: string | null;
  /** Future public registration / checkout flows may enlist an outer transaction. */
  enlistedTransaction?: sql.Transaction;
  /** When true, skips company app lock (caller already holds billingSubscriptionCompanyLockResource). */
  assumeCompanyLockHeld?: boolean;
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