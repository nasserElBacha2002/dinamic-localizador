import { useEffect } from "react";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { MarketingFooter } from "../components/MarketingFooter";
import { MarketingHeader } from "../components/MarketingHeader";
import {
  LAUNCH_PROMOTION_LANDING_HERO,
  LAUNCH_PROMOTION_LANDING_SEO,
} from "../content/launch-promotion-landing-content";
import { useDocumentMeta } from "../hooks/useDocumentMeta";
import { PublicLaunchOfferSlot } from "../sections/PublicLaunchOfferSlot";
import shared from "../styles/landing-shared.module.css";
import classes from "./launch-promotion-landing.module.css";

export function LaunchPromotionLandingPage() {
  useDocumentMeta(LAUNCH_PROMOTION_LANDING_SEO);

  useEffect(() => {
    trackMarketingEvent("landing_view");
  }, []);

  return (
    <div className={`marketing-root ${classes.page}`}>
      <MarketingHeader marketingRoot="/" demoHref={LAUNCH_PROMOTION_LANDING_HERO.trialLink.href} />
      <main>
        <section className={classes.hero} aria-labelledby="launch-promotion-title">
          <div className={classes.heroInner}>
            <p className={shared.eyebrow}>{LAUNCH_PROMOTION_LANDING_HERO.eyebrow}</p>
            <h1 id="launch-promotion-title" className={shared.title}>
              {LAUNCH_PROMOTION_LANDING_HERO.title}
            </h1>
            <p className={shared.lead}>{LAUNCH_PROMOTION_LANDING_HERO.lead}</p>
            <PublicLaunchOfferSlot ctaLocation="launch_campaign" />
            <p className={classes.note}>{LAUNCH_PROMOTION_LANDING_HERO.standardTrialNote}</p>
          </div>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}