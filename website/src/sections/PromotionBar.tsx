import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import classes from "./sections.module.css";

export function PromotionBar({ promotion }: { promotion: PublicLaunchPromotion }) {
  const freeMonths = promotion.stages
    .filter((stage) => stage.stageKind === "TRIAL_NO_COMMITMENT" || stage.stageKind === "BONIFIED")
    .reduce((months, stage) => months + stage.periodCount, 0);
  const benefit = freeMonths === 0 ? "Conocé la oferta" : freeMonths === 1 ? "1 mes gratis" : `${freeMonths} meses gratis`;

  return (
    <a
      className={classes.promoBar}
      href="#comercial"
      aria-label={`${promotion.displayName}: ${benefit}. Ver condiciones del plan`}
    >
      <span className={classes.promoBarInner}>
        <span className={classes.promoBarBadge}>Promoción</span>
        <span>
          {promotion.displayName} · <strong className={classes.promoBarLink}>{benefit}</strong>
        </span>
      </span>
    </a>
  );
}
