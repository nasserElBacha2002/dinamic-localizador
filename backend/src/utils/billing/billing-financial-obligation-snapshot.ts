import { isTrialContractKind } from "../../constants/billing-contract-kind";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import { readCommercialBenefitFromTerm } from "./commercial-benefit-reference";
import { decimal18_6Equal, quantizeToSqlDecimal18_6 } from "./commercial-benefit-decimal";
import { isDecimalString } from "../money-decimal";

export type FinancialObligationCommercialSnapshot = {
  snapshotAgreedAmount: string;
  snapshotCurrency: string;
};

export const resolveFinancialObligationSnapshotFromTerm = (
  term: BillingSubscriptionTerm,
): FinancialObligationCommercialSnapshot => {
  const benefit = readCommercialBenefitFromTerm(term);
  const rawAmount = benefit != null ? benefit.finalAmount : term.agreedAmount;
  if (!isDecimalString(rawAmount)) {
    throw new Error("invalid agreed amount on contractual term");
  }
  return {
    snapshotAgreedAmount: quantizeToSqlDecimal18_6(rawAmount),
    snapshotCurrency: term.currency.trim().toUpperCase(),
  };
};

export const isTermFinanciallyBillable = (term: BillingSubscriptionTerm): boolean =>
  term.contractKind != null && !isTrialContractKind(term.contractKind);

export const assertCommercialEligibilityForFinancialObligation = (input: {
  policy: CompanyBillingPolicy;
  term: BillingSubscriptionTerm;
  snapshotAgreedAmount: string;
}): void => {
  if (!isTermFinanciallyBillable(input.term)) {
    throw new Error("term not financially billable");
  }
  if (input.policy.isExempt || !input.policy.requiresPayment) {
    throw new Error("company not payment eligible");
  }
  if (decimal18_6Equal(input.snapshotAgreedAmount, "0")) {
    throw new Error("snapshot amount is zero");
  }
};