/** Typed contractual marker on billing_subscription_terms (DIN-584). */
export const BILLING_CONTRACT_KINDS = [
  "STANDARD_PAID",
  "STANDARD_TRIAL",
  "CUSTOM_NEGOTIATED",
  "ADMIN_STANDARD",
] as const;

export type BillingContractKind = (typeof BILLING_CONTRACT_KINDS)[number];

export const isTrialContractKind = (kind: string | null | undefined): boolean =>
  kind === "STANDARD_TRIAL";