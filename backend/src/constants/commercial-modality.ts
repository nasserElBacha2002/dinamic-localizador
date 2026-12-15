/**
 * Platform-facing commercial modalities (DIN-584).
 * Internal names may differ from marketing labels.
 */
export const COMMERCIAL_MODALITIES = [
  "TRIAL",
  "STANDARD",
  "CUSTOM",
  "EXEMPTION_TEMP",
  "EXEMPTION_PERM",
  "TRIAL_EXPIRED_READ_ONLY",
  "LEGACY_UNMARKED",
] as const;

export type CommercialModality = (typeof COMMERCIAL_MODALITIES)[number];

export const COMMERCIAL_OPERATIONAL_RESTRICTIONS = [
  "NONE",
  "TRIAL_LIMITS",
  "TRIAL_EXPIRED_READ_ONLY",
  "FINANCIAL_PAYMENT_SUSPENDED",
] as const;

export type CommercialOperationalRestriction =
  (typeof COMMERCIAL_OPERATIONAL_RESTRICTIONS)[number];