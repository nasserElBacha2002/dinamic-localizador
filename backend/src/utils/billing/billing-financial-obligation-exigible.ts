import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import { quantizeToSqlDecimal18_6 } from "./commercial-benefit-decimal";

/** Amount the client must pay (settlement / liquidación), immutable after issuance. */
export const resolveObligationExigibleAmount = (obligation: BillingFinancialObligation): string =>
  quantizeToSqlDecimal18_6(obligation.settlementAgreedAmount);

/** Currency used for payments, balances, and morosity against this obligation. */
export const resolveObligationExigibleCurrency = (obligation: BillingFinancialObligation): string =>
  obligation.settlementCurrency.trim().toUpperCase();