import { env } from "./env";
import { publicTrialRegistrationConfig } from "./public-trial-registration";
import { userRepository } from "../repositories/identity/user.repository";
import { resolveConfiguredPublicTrialOffer } from "../utils/billing/public-trial-offer";

export type PublicTrialRegistrationStatus = {
  enabled: boolean;
  available: boolean;
};

const isProduction = (): boolean => env.NODE_ENV === "production";

const emailTransportCanDeliver = (): boolean => {
  if (env.EMAIL_TRANSPORT === "smtp") {
    return Boolean(env.SMTP_HOST);
  }
  if (env.EMAIL_TRANSPORT === "console") {
    return !isProduction();
  }
  return false;
};

const assessPublicRegistration = async (
  flow: "trial" | "promotion",
): Promise<{ ready: boolean; blockers: string[] }> => {
  const blockers: string[] = [];
  if (!publicTrialRegistrationConfig.isEnabled()) {
    return { ready: false, blockers: ["FEATURE_DISABLED"] };
  }

  const baseUrl = publicTrialRegistrationConfig.verificationBaseUrl();
  if (!baseUrl) {
    blockers.push("MISSING_VERIFICATION_BASE_URL");
  } else if (isProduction() && !baseUrl.startsWith("https://")) {
    blockers.push("VERIFICATION_BASE_URL_NOT_HTTPS");
  }

  if (!emailTransportCanDeliver()) {
    blockers.push("EMAIL_TRANSPORT_NOT_DELIVERABLE");
  }

  if (flow === "trial") {
    try {
      await resolveConfiguredPublicTrialOffer();
    } catch {
      blockers.push("TRIAL_OFFER_NOT_CONFIGURED");
    }
  }

  const actor =
    env.PUBLIC_REGISTRATION_ACTOR_USER_ID ??
    (await userRepository.findFirstActivePlatformAdmin())?.id;
  if (!actor) {
    blockers.push("PLATFORM_ACTOR_UNAVAILABLE");
  }

  return { ready: blockers.length === 0, blockers };
};

export const publicPromotionRegistrationReadiness = {
  assess: () => assessPublicRegistration("promotion"),
};

export const publicTrialRegistrationReadiness = {
  assess: () => assessPublicRegistration("trial"),

  async getPublicStatus(): Promise<PublicTrialRegistrationStatus> {
    const enabled = publicTrialRegistrationConfig.isEnabled();
    if (!enabled) {
      return { enabled: false, available: false };
    }
    const { ready } = await this.assess();
    return { enabled: true, available: ready };
  },
};