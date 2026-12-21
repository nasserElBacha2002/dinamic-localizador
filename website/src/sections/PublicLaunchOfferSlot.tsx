import { usePublicLaunchPromotion } from "../hooks/usePublicLaunchPromotion";
import { usePublicTrialRegistration } from "../hooks/usePublicTrialRegistration";
import { LaunchOfferHero } from "./LaunchOfferHero";

type PublicLaunchOfferSlotProps = {
  ctaLocation: "hero" | "launch_campaign" | "cleaning_hero";
};

export function PublicLaunchOfferSlot({ ctaLocation }: PublicLaunchOfferSlotProps) {
  const trialRegistration = usePublicTrialRegistration();
  const launchPromotion = usePublicLaunchPromotion();

  if (!launchPromotion.ready || !trialRegistration.ready || !launchPromotion.data?.promotion) {
    return <div data-slot="launch-offer-hero" hidden aria-hidden="true" />;
  }

  return (
    <LaunchOfferHero promotion={launchPromotion.data.promotion} ctaLocation={ctaLocation} />
  );
}