import { useEffect } from "react";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { SectionGuideCurve } from "../components/SectionGuideCurve";
import { WhatsAppContactLink } from "../components/WhatsAppContactLink";
import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import { DEMO_OFFER_ONE_LINER } from "../content/commercial-offers-copy";
import { HERO_CONTENT } from "../content/landing-content";
import { FAQ_TRIAL_LIMITS, formatTrialOfferOneLiner } from "../content/trial-includes";
import type { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";
import { HeroPromoPill } from "./HeroPromoPill";
import { HOME_SETUP_FACT } from "../content/home-faq-content";
import { LANDING_MOBILE_MEDIA_QUERY } from "../constants/responsive";
import { useMediaQuery } from "../hooks/useMediaQuery";
import shared from "../styles/landing-shared.module.css";
import { HeroDashboardStill } from "./HeroDashboardStill";
import { ProblemChaosRoadmap } from "./problem/ProblemChaosRoadmap";
import classes from "./sections.module.css";

function HeroTrustCheckIcon() {
  return (
    <svg className={classes.heroTrustCheck} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="8" fill="#e8f6ee" />
      <path
        d="M4.6 8.2l2.2 2.2 4.6-4.7"
        fill="none"
        stroke="#0f7a3a"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HeroTrustArrowIcon() {
  return (
    <svg className={classes.heroTrustArrow} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M3 8h9.5M9 4.5L12.5 8 9 11.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HeroSection({
  launchPromotion = null,
  catalogQuery,
}: {
  launchPromotion?: { promotion: PublicLaunchPromotion; planName: string } | null;
  catalogQuery: ReturnType<typeof usePublicCommercialCatalog>;
}) {
  const useMobileDashboardStill = useMediaQuery(LANDING_MOBILE_MEDIA_QUERY);
  const trialDays =
    catalogQuery.data?.plans.find((plan) => plan.offerKind === "TRIAL")?.trialLimits?.durationDays
    ?? FAQ_TRIAL_LIMITS.durationDays;

  useEffect(() => {
    trackMarketingEvent("landing_view");
  }, []);

  return (
    <>
      <section
        className={`${shared.section} ${classes.hero} ${classes.heroScene}`}
        aria-labelledby="hero-title"
      >
        <div className={shared.sectionInner}>
          <div className={classes.heroSplit}>
            <div className={classes.heroCopy}>
              {launchPromotion ? (
                <HeroPromoPill promotion={launchPromotion.promotion} planName={launchPromotion.planName} />
              ) : null}
              <p className={shared.eyebrow}>{HERO_CONTENT.eyebrow}</p>
              <h1 id="hero-title" className={shared.title}>
                {HERO_CONTENT.title}
              </h1>
              <p className={`${shared.lead} ${classes.heroLeadShort} ${classes.heroLeadAlign}`}>
                {HERO_CONTENT.lead}
              </p>
              <div className={classes.heroActions}>
                <a
                  className={shared.btnPrimary}
                  href={HERO_CONTENT.ctaPrimary.href}
                  onClick={() => trackMarketingEvent("cta_demo_click", { location: "hero" })}
                >
                  {HERO_CONTENT.ctaPrimary.label}
                </a>
                <WhatsAppContactLink location="hero" variant="heroPill" />
              </div>
              <div className={classes.heroTrust}>
                <a
                  className={classes.heroTrustLink}
                  href={HERO_CONTENT.ctaSecondary.href}
                  onClick={() =>
                    trackMarketingEvent("cta_how_it_works_click", { location: "hero" })
                  }
                >
                  {HERO_CONTENT.ctaSecondary.label}
                  <HeroTrustArrowIcon />
                </a>
                <span className={classes.heroTrustItem} data-testid="home-setup-fact">
                  <HeroTrustCheckIcon />
                  {HOME_SETUP_FACT}
                </span>
                <span className={classes.heroTrustOffer} data-testid="hero-offer-lines">
                  {DEMO_OFFER_ONE_LINER} {formatTrialOfferOneLiner(trialDays)}
                </span>
              </div>
            </div>
            <div className={classes.heroChaos}>
              {useMobileDashboardStill ? (
                <HeroDashboardStill />
              ) : (
                <ProblemChaosRoadmap showMicrocopy={false} className={classes.chaosRoadmapHero} />
              )}
            </div>
          </div>
        </div>
      </section>
      <SectionGuideCurve variant="hero" />
    </>
  );
}
