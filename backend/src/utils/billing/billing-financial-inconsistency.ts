import {
  compareFinancialAggregateScaled,
  toScaledFinancialAggregate,
} from "./billing-financial-aggregate-arithmetic";
import { toScaledPersistedDecimal18_6, quantizeToSqlDecimal18_6 } from "./commercial-benefit-decimal";

/** Raised when persisted movements produce impossible financial totals. */
export class BillingFinancialInconsistencyError extends Error {
  readonly code = "BILLING_FINANCIAL_INCONSISTENT_STATE" as const;

  constructor(message: string) {
    super(message);
    this.name = "BillingFinancialInconsistencyError";
  }
}

export const assertReversalsDoNotExceedPayments = (
  totalPayments: string,
  totalReversals: string,
): void => {
  const paymentsScaled = toScaledFinancialAggregate(totalPayments);
  const reversalsScaled = toScaledFinancialAggregate(totalReversals);
  if (compareFinancialAggregateScaled(reversalsScaled, paymentsScaled) > 0) {
    throw new BillingFinancialInconsistencyError(
      "Las reversiones registradas superan los pagos de la obligación.",
    );
  }
};

export const assertNetPaidDoesNotExceedObligation = (
  netPaidAmount: string,
  originalAmount: string,
): void => {
  const netScaled = toScaledFinancialAggregate(netPaidAmount);
  const originalScaled = toScaledPersistedDecimal18_6(quantizeToSqlDecimal18_6(originalAmount));
  if (compareFinancialAggregateScaled(netScaled, originalScaled) > 0) {
    throw new BillingFinancialInconsistencyError(
      "El abonado neto supera el importe original de la obligación.",
    );
  }
};