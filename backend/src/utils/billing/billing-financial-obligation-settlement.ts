import type sql from "mssql";
import { AppError } from "../../errors/app-error";
import { billingFxConfig } from "../../config/billing-fx";
import type { BillingFxQuote } from "../../types/billing-fx-quote";
import type { BillingFxRoundingPolicy } from "../../constants/billing-fx";
import { billingFxQuoteRepository } from "../../repositories/billing/billing-fx-quote.repository";
import { compareDecimal18_6, quantizeToSqlDecimal18_6 } from "./commercial-benefit-decimal";
import { toScaledFxRate } from "./billing-fx-decimal";
import {
  convertContractAmountWithFxRate,
  resolveDefaultRoundingPolicy,
} from "./billing-fx-monetary-conversion";
import { parseContractInstant } from "./billing-financial-obligation-period";

export type FinancialObligationSettlementSnapshot = {
  settlementAgreedAmount: string;
  settlementCurrency: string;
  fxQuoteId: string | null;
  fxQuoteRate: string | null;
  fxQuoteSource: string | null;
  fxQuoteEffectiveAt: string | null;
  fxRoundingPolicy: BillingFxRoundingPolicy | null;
};

const assertCurrencyCode = (value: string, code: string): string => {
  const normalized = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new AppError(400, code, "Moneda inválida.");
  }
  return normalized;
};

const assertRateWithinBounds = (rate: string): void => {
  const scaled = toScaledFxRate(rate);
  const min = toScaledFxRate(billingFxConfig.getMinimumRate());
  const max = toScaledFxRate(billingFxConfig.getMaximumRate());
  if (scaled <= 0n || scaled < min || scaled > max) {
    throw new AppError(400, "BILLING_FX_RATE_OUT_OF_RANGE", "La cotización está fuera de rango permitido.");
  }
};

const msPerDay = 24 * 60 * 60 * 1000;

const resolveNotOlderThan = (referenceAt: Date): Date => {
  const days = billingFxConfig.getQuoteMaxAgeCalendarDays();
  return new Date(referenceAt.getTime() - days * msPerDay);
};

const buildSameCurrencySettlement = (input: {
  contractAmount: string;
  contractCurrency: string;
}): FinancialObligationSettlementSnapshot => ({
  settlementAgreedAmount: quantizeToSqlDecimal18_6(input.contractAmount),
  settlementCurrency: input.contractCurrency,
  fxQuoteId: null,
  fxQuoteRate: null,
  fxQuoteSource: null,
  fxQuoteEffectiveAt: null,
  fxRoundingPolicy: null,
});

const snapshotFromQuote = (input: {
  contractAmount: string;
  contractCurrency: string;
  settlementCurrency: string;
  quote: BillingFxQuote;
  roundingPolicy: BillingFxRoundingPolicy;
}): FinancialObligationSettlementSnapshot => {
  const settlementAgreedAmount = convertContractAmountWithFxRate({
    contractAmount: input.contractAmount,
    rate: input.quote.rate,
    settlementCurrency: input.settlementCurrency,
    roundingPolicy: input.roundingPolicy,
  });
  if (compareDecimal18_6(settlementAgreedAmount, "0") <= 0) {
    throw new AppError(
      409,
      "BILLING_FX_ZERO_SETTLEMENT",
      "La conversión produjo un importe de liquidación inválido.",
    );
  }
  return {
    settlementAgreedAmount,
    settlementCurrency: input.settlementCurrency,
    fxQuoteId: input.quote.id,
    fxQuoteRate: input.quote.rate,
    fxQuoteSource: input.quote.source,
    fxQuoteEffectiveAt: input.quote.effectiveAt,
    fxRoundingPolicy: input.roundingPolicy,
  };
};

export const resolveFinancialObligationSettlementInTransaction = async (
  transaction: sql.Transaction,
  input: {
    contractAmount: string;
    contractCurrency: string;
    settlementCurrency?: string;
    fxQuoteReferenceAt: Date | string;
    roundingPolicy?: BillingFxRoundingPolicy;
    /** Injectable quote for unit tests (must still be persisted when used in production flows). */
    injectedQuote?: BillingFxQuote | null;
  },
): Promise<FinancialObligationSettlementSnapshot> => {
  const contractCurrency = assertCurrencyCode(input.contractCurrency, "BILLING_FINANCIAL_INVALID_CURRENCY");
  const settlementCurrency = assertCurrencyCode(
    input.settlementCurrency ?? contractCurrency,
    "BILLING_FX_INVALID_SETTLEMENT_CURRENCY",
  );
  const contractAmount = quantizeToSqlDecimal18_6(input.contractAmount);
  const referenceAt = parseContractInstant(input.fxQuoteReferenceAt);

  if (settlementCurrency === contractCurrency) {
    if (input.injectedQuote) {
      throw new AppError(
        400,
        "BILLING_FX_QUOTE_NOT_NEEDED",
        "No se requiere cotización cuando la moneda de liquidación coincide con la contractual.",
      );
    }
    return buildSameCurrencySettlement({ contractAmount, contractCurrency });
  }

  const roundingPolicy = input.roundingPolicy ?? resolveDefaultRoundingPolicy(settlementCurrency);

  let quote = input.injectedQuote ?? null;
  if (!quote) {
    const notOlderThan = resolveNotOlderThan(referenceAt);
    const allowedSources = billingFxConfig.listAuthorizedSettlementSources();
    if (allowedSources.length === 0) {
      throw new AppError(
        409,
        "BILLING_FX_SOURCE_NOT_ALLOWED",
        "No hay fuentes de cotización autorizadas para liquidación.",
      );
    }
    quote = await billingFxQuoteRepository.findEffectiveInTransaction(transaction, {
      fromCurrency: contractCurrency,
      toCurrency: settlementCurrency,
      referenceAt,
      notOlderThan,
      allowedSources,
    });
  }

  if (!quote) {
    throw new AppError(
      409,
      "BILLING_FX_QUOTE_NOT_FOUND",
      "No hay una cotización válida y autorizada para la fecha de referencia.",
    );
  }

  if (
    quote.fromCurrency.trim().toUpperCase() !== contractCurrency ||
    quote.toCurrency.trim().toUpperCase() !== settlementCurrency
  ) {
    throw new AppError(409, "BILLING_FX_QUOTE_PAIR_MISMATCH", "La cotización no corresponde al par de monedas.");
  }

  const quoteEffectiveAt = new Date(quote.effectiveAt);
  if (quoteEffectiveAt.getTime() > referenceAt.getTime()) {
    throw new AppError(409, "BILLING_FX_QUOTE_FUTURE", "La cotización es posterior a la fecha de referencia.");
  }

  assertRateWithinBounds(quote.rate);
  return snapshotFromQuote({
    contractAmount,
    contractCurrency,
    settlementCurrency,
    quote,
    roundingPolicy,
  });
};