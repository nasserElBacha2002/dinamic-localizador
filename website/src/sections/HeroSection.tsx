import { useEffect } from "react";
import { trackMarketingEvent } from "../analytics/marketing-events";
import { SectionGuideCurve } from "../components/SectionGuideCurve";
import { HERO_CONTENT } from "../content/landing-content";
import { HOME_SETUP_FACT } from "../content/home-faq-content";
import { usePublicTrialRegistration } from "../hooks/usePublicTrialRegistration";
import shared from "../styles/landing-shared.module.css";
import { ProblemChaosRoadmap } from "./problem/ProblemChaosRoadmap";
import classes from "./sections.module.css";

export function HeroSection() {
  const trialRegistration = usePublicTrialRegistration();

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
              {/* DIN-642 fase F: espacio reservado para la oferta de lanzamiento. No completar en DIN-669. */}
              <div data-slot="launch-offer-hero" hidden aria-hidden="true" />
              <div className={classes.heroActions}>
                <a
                  className={shared.btnPrimary}
                  href={HERO_CONTENT.ctaPrimary.href}
                  onClick={() => trackMarketingEvent("cta_demo_click", { location: "hero" })}
                >
                  {HERO_CONTENT.ctaPrimary.label}
                </a>
                <a
                  className={classes.heroTextLink}
                  href={HERO_CONTENT.ctaSecondary.href}
                  onClick={() =>
                    trackMarketingEvent("cta_how_it_works_click", { location: "hero" })
                  }
                >
                  {HERO_CONTENT.ctaSecondary.label}
                </a>
              </div>
              <p className={classes.heroSetupFact} data-testid="home-setup-fact">
                <span className={classes.heroSetupFactPill}>
                  <span className={classes.heroSetupFactDot} aria-hidden="true" />
                  {HOME_SETUP_FACT}
                  <span className={classes.heroSetupFactShine} aria-hidden="true" />
                </span>
              </p>
              {trialRegistration.ready ? (
                <p className={classes.heroTrial} data-testid="hero-trial-cta">
                  {HERO_CONTENT.trialNote}
                </p>
              ) : null}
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
