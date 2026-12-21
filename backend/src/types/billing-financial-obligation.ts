import type sql from "mssql";
import type { BillingFxRoundingPolicy } from "../constants/billing-fx";

export type BillingFinancialObligation = {
  id: string;
  companyId: string;
  billingSubscriptionId: string;
  billingSubscriptionTermId: string;
  contractPeriodStart: string;
  contractPeriodEnd: string;
  /** Importe contractual acordado (snapshot inmutable del término). */
  snapshotAgreedAmount: string;
  /** Moneda contractual del término. */
  snapshotCurrency: string;
  /** Importe exigible al cliente en moneda de liquidación. */
  settlementAgreedAmount: string;
  settlementCurrency: string;
  fxQuoteId: string | null;
  fxQuoteRate: string | null;
  fxQuoteSource: string | null;
  fxQuoteEffectiveAt: string | null;
  fxRoundingPolicy: BillingFxRoundingPolicy | null;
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
  /**
   * When set and distinct from the contractual currency, resolves an FX quote at
   * `fxQuoteReferenceAt` (defaults to period start) and snapshots settlement fields.
   */
  settlementCurrency?: string;
  fxQuoteReferenceAt?: Date | string;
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