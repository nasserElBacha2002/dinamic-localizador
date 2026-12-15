import type { BillingPeriod } from "../../constants/billing-catalog";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import { billingFinancialBankTransferConfig } from "../../config/billing-financial-bank-transfer";
import {
  addUtcBillingPeriodEnd,
  addUtcCalendarDays,
  parseContractInstant,
} from "../billing/billing-financial-obligation-period";
import {
  isTermFinanciallyBillable,
  resolveFinancialObligationSnapshotFromTerm,
} from "../billing/billing-financial-obligation-snapshot";
import { decimal18_6Equal } from "../billing/commercial-benefit-decimal";

export type RegistrationInitialObligationSchedule = {
  contractPeriodStart: Date;
  contractPeriodEnd: Date;
  dueAt: Date;
  billingSubscriptionTermId: string;
};

export const shouldGenerateRegistrationInitialObligation = (input: {
  policy: CompanyBillingPolicy;
  term: BillingSubscriptionTerm;
}): boolean => {
  if (!isTermFinanciallyBillable(input.term)) {
    return false;
  }
  if (input.policy.isExempt || !input.policy.requiresPayment) {
    return false;
  }
  const snapshot = resolveFinancialObligationSnapshotFromTerm(input.term);
  if (decimal18_6Equal(snapshot.snapshotAgreedAmount, "0")) {
    return false;
  }
  return true;
};

export const buildRegistrationInitialObligationSchedule = (input: {
  term: BillingSubscriptionTerm;
  billingPeriod: BillingPeriod;
}): RegistrationInitialObligationSchedule => {
  const periodStart = parseContractInstant(input.term.effectiveFrom);
  const periodEnd = addUtcBillingPeriodEnd(input.billingPeriod, periodStart);
  const dueAt = addUtcCalendarDays(
    periodStart,
    billingFinancialBankTransferConfig.getInitialObligationDueCalendarDays(),
  );
  return {
    contractPeriodStart: periodStart,
    contractPeriodEnd: periodEnd,
    dueAt,
    billingSubscriptionTermId: input.term.id,
  };
};