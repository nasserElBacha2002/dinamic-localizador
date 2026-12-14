import { env } from "../../config/env";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import type { BillingFinancialSuspension } from "../../types/billing-financial-suspension";

export const applyFinancialSuspensionPolicyOverlay = (
  policy: CompanyBillingPolicy,
  openSuspension: BillingFinancialSuspension | null,
): CompanyBillingPolicy => {
  if (!openSuspension) {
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

  const enforcementRaw = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
  const enforcementEnabled =
    enforcementRaw === "true"
      ? true
      : enforcementRaw === "false"
        ? false
        : env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
  if (!enforcementEnabled) {
    return withSuspension;
  }

  if (policy.operationalRestriction === "TRIAL_EXPIRED_READ_ONLY") {
    return withSuspension;
  }

  return {
    ...withSuspension,
    operationalRestriction: "FINANCIAL_PAYMENT_SUSPENDED",
  };
};