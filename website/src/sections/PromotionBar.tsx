import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import { formatFreeMonths } from "../utils/public-commercial-labels";
import classes from "./sections.module.css";

export function PromotionBar({ promotion, planName }: { promotion: PublicLaunchPromotion; planName: string }) {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";

  return (
    <a
      className={classes.promoBar}
      href="#comercial"
      aria-label={`${promotion.displayName}: ${benefit} en ${planName}. Ver condiciones del plan`}
    >
      <span className={classes.promoBarInner}>
        <span className={classes.promoBarBadge}>Promoción</span>
        <span>
          {promotion.displayName} · <strong className={classes.promoBarLink}>{benefit}</strong> en {planName}
        </span>
      </span>
    </a>
  );
}
