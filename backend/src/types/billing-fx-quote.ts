export type BillingFxQuote = {
  id: string;
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  source: string;
  effectiveAt: string;
  createdByUserId: string | null;
  adjustmentReason: string | null;
  createdAt: string;
};

export type RegisterBillingFxQuoteInput = {
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  source: string;
  effectiveAt: Date | string;
  createdByUserId?: string | null;
  adjustmentReason?: string | null;
  enlistedTransaction?: import("mssql").Transaction;
};

export type ResolveBillingFxQuoteInput = {
  fromCurrency: string;
  toCurrency: string;
  referenceAt: Date | string;
  enlistedTransaction?: import("mssql").Transaction;
};