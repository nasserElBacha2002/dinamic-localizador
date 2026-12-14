import { HOME_FAQ, homeTrialFacts, SECURITY_PRIVATE_PATH } from "../content/home-faq-content";
import shared from "../styles/landing-shared.module.css";
import type { PublicCommercialTrialLimits } from "../types/public-commercial-catalog";
import classes from "./sections.module.css";

export function HomeFaqSection({ trialLimits }: { trialLimits?: PublicCommercialTrialLimits | null }) {
  return (
    <section
      id={HOME_FAQ.id}
      className={`${shared.section} ${classes.faqSection}`}
      aria-labelledby="home-faq-title"
    >
      <div className={shared.sectionInner}>
        <h2 id="home-faq-title" className={shared.title}>{HOME_FAQ.title}</h2>
        <div className={classes.faqList}>
          <details className={classes.faqItem}>
            <summary className={classes.homeFaqQuestion}>{HOME_FAQ.trialQuestion}</summary>
            <ul className={classes.faqAnswer}>
              {homeTrialFacts(trialLimits).map((fact) => <li key={fact}>{fact}</li>)}
            </ul>
          </details>
          <details className={classes.faqItem}>
            <summary className={classes.homeFaqQuestion}>{HOME_FAQ.securityQuestion}</summary>
            <p className={classes.faqAnswer}>
              {HOME_FAQ.securityAnswer} <a href={SECURITY_PRIVATE_PATH}>{HOME_FAQ.securityLinkLabel}</a>
            </p>
          </details>
          <details className={classes.faqItem}>
            <summary className={classes.homeFaqQuestion}>{HOME_FAQ.setupQuestion}</summary>
            <p className={classes.faqAnswer}>{HOME_FAQ.setupAnswer}</p>
          </details>
        </div>
        {/* DIN-642 fase F: espacio reservado para la oferta de lanzamiento. No completar en DIN-669. */}
        <div data-slot="launch-offer-faq" hidden aria-hidden="true" />
      </div>
    </section>
  );
}
