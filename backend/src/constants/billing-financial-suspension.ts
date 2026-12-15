export const BILLING_FINANCIAL_SUSPENSION_CAUSES = ["AUTOMATIC_DELINQUENCY"] as const;
export type BillingFinancialSuspensionCause =
  (typeof BILLING_FINANCIAL_SUSPENSION_CAUSES)[number];

export const BILLING_FINANCIAL_SUSPENSION_ORIGINS = [
  "AUTOMATIC_SYSTEM",
  "ADMIN_MANUAL",
] as const;
export type BillingFinancialSuspensionOrigin =
  (typeof BILLING_FINANCIAL_SUSPENSION_ORIGINS)[number];

export const BILLING_FINANCIAL_SUSPENSION_RESOLUTION_CAUSES = [
  "AUTOMATIC_DEBT_CLEARED",
  "ADMIN_MANUAL",
] as const;
export type BillingFinancialSuspensionResolutionCause =
  (typeof BILLING_FINANCIAL_SUSPENSION_RESOLUTION_CAUSES)[number];

export const BILLING_FINANCIAL_SUSPENSION_DELINQUENCY_WORKER_NAME =
  "billing_financial_suspension_delinquency";