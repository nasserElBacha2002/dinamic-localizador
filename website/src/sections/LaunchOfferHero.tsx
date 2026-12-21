import { trackMarketingEvent } from "../analytics/marketing-events";
import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import shared from "../styles/landing-shared.module.css";
import classes from "./sections.module.css";

type LaunchOfferHeroProps = {
  promotion: PublicLaunchPromotion;
  ctaLocation?: "hero" | "launch_campaign" | "cleaning_hero";
};

export function LaunchOfferHero({ promotion, ctaLocation = "hero" }: LaunchOfferHeroProps) {
  return (
    <div
      className={classes.launchOfferHero}
      data-slot="launch-offer-hero"
      data-testid="launch-offer-hero"
    >
      <p className={classes.launchOfferEyebrow}>{promotion.displayName}</p>
      {promotion.description ? (
        <p className={classes.launchOfferHeadline}>{promotion.description}</p>
      ) : null}
      <ul className={classes.launchOfferSteps} aria-label="Etapas de la promoción">
        {promotion.stages.map((stage) => (
          <li key={stage.stageOrder}>{stage.summary}</li>
        ))}
      </ul>
      <p className={classes.launchOfferPrice}>
        Referencia{" "}
        <strong>
          USD {promotion.referenceMonthlyAmount.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1")}/mes
        </strong>
        . {promotion.settlementNote}
      </p>
      <a
        className={shared.btnPrimary}
        href={promotion.registrationPath}
        onClick={() =>
          trackMarketingEvent("cta_launch_promotion_click", {
            location: ctaLocation,
            promotionCode: promotion.promotionCode,
          })
        }
      >
        Solicitar promoción
      </a>
    </div>
  );
}