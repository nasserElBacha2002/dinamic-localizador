export const CONSENT_DENIED = {
  ad_storage: "denied",
  analytics_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
} as const;

export const CONSENT_DEFAULT = {
  ...CONSENT_DENIED,
  analytics_storage: "granted",
  wait_for_update: 500,
} as const;

export const CONSENT_GRANTED = {
  ad_storage: "granted",
  analytics_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
} as const;

export type MeasurementConsentState = typeof CONSENT_DENIED | typeof CONSENT_GRANTED;
