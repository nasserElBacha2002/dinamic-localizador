/** Destination currency units per one unit of origin currency (e.g. ARS per USD). */
export const BILLING_FX_RATE_DECIMAL_SCALE = 8;

export const BILLING_FX_ADMIN_SOURCE = "ADMIN_REGISTERED" as const;

export const BILLING_FX_SIMULATED_TEST_SOURCE = "SIMULATED_TEST" as const;

export const BILLING_FX_ROUNDING_POLICIES = ["HALF_UP_2DP_ARS", "PRESERVE_18_6"] as const;

export type BillingFxRoundingPolicy = (typeof BILLING_FX_ROUNDING_POLICIES)[number];