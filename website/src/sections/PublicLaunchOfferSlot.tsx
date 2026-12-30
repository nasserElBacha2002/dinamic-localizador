import { trackMarketingEvent } from "../analytics/marketing-events";
import { usePublicLaunchPromotion } from "../hooks/usePublicLaunchPromotion";
import { formatPublicAmount } from "../utils/public-commercial-labels";
import shared from "../styles/landing-shared.module.css";
import classes from "./sections.module.css";

export function PublicLaunchOfferSlot({
  ctaLocation,
}: {
  ctaLocation: "launch_campaign" | "cleaning_hero" | "security_hero" | "facility_hero";
}) {
  const launchPromotion = usePublicLaunchPromotion();
  const promotion = launchPromotion.ready ? launchPromotion.data?.promotion : null;
  if (!promotion) return null;

  const promotionCurrencyDisplay =
    promotion.referenceCurrency.trim().toUpperCase() === "ARS" ? "symbol" : "code";

  return (
    <div className={classes.campaignOffer}>
      <p className={classes.launchOfferEyebrow}>{promotion.displayName}</p>
      <ul className={classes.launchOfferSteps} aria-label="Etapas de la promoción">
        {promotion.stages.map((stage) => (
          <li key={stage.stageOrder}>{stage.summary}</li>
        ))}
      </ul>
      <p className={classes.launchOfferPrice}>
        Referencia{" "}
        <strong>
          {formatPublicAmount(
            promotion.referenceMonthlyAmount,
            promotion.referenceCurrency,
            promotionCurrencyDisplay,
          )}
          /mes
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
