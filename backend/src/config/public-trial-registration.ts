import { env } from "./env";

export const publicTrialRegistrationConfig = {
  isEnabled(): boolean {
    return env.PUBLIC_TRIAL_REGISTRATION_ENABLED === true;
  },
  verificationTtlMs(): number {
    const hours = env.PUBLIC_TRIAL_EMAIL_VERIFICATION_TTL_HOURS ?? 48;
    return hours * 60 * 60 * 1000;
  },
  verificationBaseUrl(): string | null {
    return env.PUBLIC_TRIAL_VERIFICATION_BASE_URL ?? null;
  },
};