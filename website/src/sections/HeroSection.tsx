import { useEffect } from "react";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { SectionGuideCurve } from "../components/SectionGuideCurve";
import { buildOperationsTrialRegistrationUrl } from "../config/operations-app-url";
import { HERO_CONTENT } from "../content/landing-content";
import { usePublicTrialRegistration } from "../hooks/usePublicTrialRegistration";
import { LAUNCH_PROMOTION } from "../content/launch-promotion";
import shared from "../styles/landing-shared.module.css";
import { ProblemChaosRoadmap } from "./problem/ProblemChaosRoadmap";
import classes from "./sections.module.css";

export function HeroSection() {
  const trialRegistration = usePublicTrialRegistration();
  const trialHref = trialRegistration.ready ? buildOperationsTrialRegistrationUrl() : null;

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
              <p className={shared.eyebrow}>{HERO_CONTENT.eyebrow}</p>
              <h1 id="hero-title" className={shared.title}>
                {HERO_CONTENT.title}
              </h1>
              <p className={`${shared.lead} ${classes.heroLeadShort} ${classes.heroLeadAlign}`}>
                {HERO_CONTENT.lead}
              </p>
              <p className={classes.heroOffer}>{HERO_CONTENT.offer}</p>
              <p className={classes.heroOfferDetails}>
                <strong>{LAUNCH_PROMOTION.trialNote}</strong>{" "}
                {LAUNCH_PROMOTION.registration}
              </p>
              <div className={classes.heroActions}>
                <a
                  className={shared.btnPrimary}
                  href={HERO_CONTENT.ctaPrimary.href}
                  onClick={() => trackMarketingEvent("cta_demo_click", { location: "hero" })}
                >
                  {HERO_CONTENT.ctaPrimary.label}
                </a>
                <a
                  className={shared.btnGhost}
                  href={HERO_CONTENT.ctaSecondary.href}
                  onClick={() =>
                    trackMarketingEvent("cta_how_it_works_click", { location: "hero" })
                  }
                >
                  {HERO_CONTENT.ctaSecondary.label}
                </a>
                {trialHref ? (
                  <a
                    className={shared.btnGhost}
                    href={trialHref}
                    data-testid="hero-trial-cta"
                    onClick={() => trackMarketingEvent("cta_trial_click", { location: "hero" })}
                  >
                    {HERO_CONTENT.ctaTrial.label}
                  </a>
                ) : null}
              </div>
              <a className={classes.heroTermsLink} href={`#${LAUNCH_PROMOTION.termsId}`}>
                {LAUNCH_PROMOTION.termsLinkLabel}
              </a>
            </div>
            <div className={classes.heroChaos}>
              <ProblemChaosRoadmap showMicrocopy={false} className={classes.chaosRoadmapHero} />
            </div>
          </div>
        </div>
      </section>
      <SectionGuideCurve variant="hero" />
    </>
  );
}
