import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import type { BillingFinancialSuspension } from "../../types/billing-financial-suspension";
import { shouldExposeEffectiveFinancialSuspension } from "../../utils/billing/billing-financial-suspension-enforcement";

export const applyFinancialSuspensionPolicyOverlay = (
  policy: CompanyBillingPolicy,
  openSuspension: BillingFinancialSuspension | null,
): CompanyBillingPolicy => {
  if (!openSuspension || !shouldExposeEffectiveFinancialSuspension()) {
    return {
      ...policy,
      financialSuspensionActive: false,
      financialSuspensionStartedAt: null,
    };
  }

  if (policy.isExempt || !policy.requiresPayment) {
    return {
      ...policy,
      financialSuspensionActive: false,
      financialSuspensionStartedAt: null,
    };
  }

  const withSuspension: CompanyBillingPolicy = {
    ...policy,
    financialSuspensionActive: true,
    financialSuspensionStartedAt: openSuspension.startedAt,
  };

  if (policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY") {
    return withSuspension;
  }

  return {
    ...withSuspension,
    operationalRestriction: "FINANCIAL_PAYMENT_SUSPENDED",
  };
};