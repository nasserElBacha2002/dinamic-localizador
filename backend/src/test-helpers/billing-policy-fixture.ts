import type { CompanyBillingPolicy } from "../types/billing-company-exemption";

export const billingPolicyFixture = (
  overrides: Partial<CompanyBillingPolicy> & Pick<CompanyBillingPolicy, "companyId">,
): CompanyBillingPolicy => ({
  isExempt: false,
  exemptionReason: null,
  requiresPayment: true,
  enforceSeatLimit: true,
  allowCommercialSuspension: false,
  commercialModality: "LEGACY_UNMARKED",
  operationalRestriction: "NONE",
  trialEndsAt: null,
  trialStartedAt: null,
  financialSuspensionActive: false,
  financialSuspensionStartedAt: null,
  ...overrides,
});