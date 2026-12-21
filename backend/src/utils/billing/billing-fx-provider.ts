import type { BillingFxQuote } from "../../types/billing-fx-quote";

/**
 * Provider hook for future automatic FX sources. Phase 2 persists admin quotes only;
 * production does not call external providers.
 */
export type BillingFxQuoteProviderContext = {
  fromCurrency: string;
  toCurrency: string;
  referenceAt: Date;
};

export type BillingFxQuoteProvider = {
  readonly sourceCode: string;
  resolveQuote(
    context: BillingFxQuoteProviderContext,
  ): Promise<BillingFxQuote | null>;
};

export type BillingFxSimulatedQuoteProvider = BillingFxQuoteProvider & {
  readonly kind: "SIMULATED_TEST";
};