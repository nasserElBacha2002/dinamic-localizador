import type { BillingFinancialObligation } from "../types/billing-financial-obligation";

export const buildTestFinancialObligation = (
  overrides: Partial<BillingFinancialObligation> = {},
): BillingFinancialObligation => {
  const base: BillingFinancialObligation = {
    id: "11111111-1111-1111-1111-111111111111",
    companyId: "22222222-2222-2222-2222-222222222222",
    billingSubscriptionId: "33333333-3333-3333-3333-333333333333",
    billingSubscriptionTermId: "44444444-4444-4444-4444-444444444444",
    contractPeriodStart: "2030-01-01T00:00:00.000Z",
    contractPeriodEnd: "2030-02-01T00:00:00.000Z",
    snapshotAgreedAmount: "100.000000",
    snapshotCurrency: "USD",
    settlementAgreedAmount: "100.000000",
    settlementCurrency: "USD",
    fxQuoteId: null,
    fxQuoteRate: null,
    fxQuoteSource: null,
    fxQuoteEffectiveAt: null,
    fxRoundingPolicy: null,
    dueAt: "2030-01-20T00:00:00.000Z",
    createdByUserId: null,
    createdAt: "2030-01-01T00:00:00.000Z",
  };
  const merged = { ...base, ...overrides };
  return {
    ...merged,
    settlementAgreedAmount: overrides.settlementAgreedAmount ?? merged.snapshotAgreedAmount,
    settlementCurrency: overrides.settlementCurrency ?? merged.snapshotCurrency,
    fxQuoteId: overrides.fxQuoteId !== undefined ? overrides.fxQuoteId : merged.fxQuoteId,
    fxQuoteRate: overrides.fxQuoteRate !== undefined ? overrides.fxQuoteRate : merged.fxQuoteRate,
    fxQuoteSource:
      overrides.fxQuoteSource !== undefined ? overrides.fxQuoteSource : merged.fxQuoteSource,
    fxQuoteEffectiveAt:
      overrides.fxQuoteEffectiveAt !== undefined
        ? overrides.fxQuoteEffectiveAt
        : merged.fxQuoteEffectiveAt,
    fxRoundingPolicy:
      overrides.fxRoundingPolicy !== undefined
        ? overrides.fxRoundingPolicy
        : merged.fxRoundingPolicy,
  };
};