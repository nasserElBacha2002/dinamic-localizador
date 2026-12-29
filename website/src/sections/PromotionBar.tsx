import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import {
  buildPromotionBarAriaLabel,
  buildPromotionBarCompactLabel,
} from "../content/promotion-bar-copy";
import { formatFreeMonths } from "../utils/public-commercial-labels";
import classes from "./sections.module.css";

export function PromotionBar({ promotion, planName }: { promotion: PublicLaunchPromotion; planName: string }) {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";
  const compactLabel = buildPromotionBarCompactLabel(promotion);

  return (
    <a
      className={classes.promoBar}
      href="#comercial"
      aria-label={buildPromotionBarAriaLabel(promotion, planName)}
    >
      <span className={classes.promoBarInner}>
        <span className={classes.promoBarBadge}>Promoción</span>
        <span className={classes.promoBarMessage}>
          <span className={classes.promoBarTextCompact} aria-hidden="true">
            {compactLabel}
          </span>
          <span className={classes.promoBarTextFull}>
            {promotion.displayName} · <strong className={classes.promoBarLink}>{benefit}</strong> en {planName}
          </span>
        </span>
      </span>
    </a>
  );
}