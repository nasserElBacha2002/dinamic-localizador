import { env } from "../config/env";

export const BILLING_TRIAL_PLAN_CODE = "DINAMIC_TRIAL_15D";
// Stable historical tier code used by the seed to find the persisted tier.
export const BILLING_TRIAL_TIER_CODE = "TRIAL_15D_10SEATS";

export const defaultTrialDurationDays = (): number =>
  env.PUBLIC_TRIAL_DURATION_DAYS ?? 15;

export const defaultTrialSeatMax = (): number => env.PUBLIC_TRIAL_SEAT_MAX ?? 12;

export const defaultTrialLocationMax = (): number => env.PUBLIC_TRIAL_LOCATION_MAX ?? 4;

export const defaultTrialWhatsappDailyTurns = (): number =>
  env.PUBLIC_TRIAL_WHATSAPP_DAILY_TURNS ?? 15;

export const defaultTrialWhatsappWeeklyTurns = (): number =>
  env.PUBLIC_TRIAL_WHATSAPP_WEEKLY_TURNS ?? 45;

export const defaultTrialWhatsappDailyOutbounds = (): number =>
  env.PUBLIC_TRIAL_WHATSAPP_DAILY_OUTBOUNDS ?? 25;

export const defaultTrialWhatsappWeeklyOutbounds = (): number =>
  env.PUBLIC_TRIAL_WHATSAPP_WEEKLY_OUTBOUNDS ?? 75;

export const defaultTrialWhatsappCompanyDailyOutbounds = (): number =>
  env.PUBLIC_TRIAL_WHATSAPP_COMPANY_DAILY_OUTBOUNDS ?? 120;

export const BILLING_TRIAL_REFERENCE_MARKER = "DIN584_TRIAL";