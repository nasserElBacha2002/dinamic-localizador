import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import { formatFreeMonths } from "../utils/public-commercial-labels";
import classes from "./sections.module.css";

/** Pill de una línea sobre el titular del hero; ancla a la sección comercial / plan. */
export function HeroPromoPill({ promotion, planName }: { promotion: PublicLaunchPromotion; planName: string }) {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";

  return (
    <a
      className={classes.heroPromoPill}
      href="#comercial"
      data-testid="hero-promo-pill"
      aria-label={`${promotion.displayName}: ${benefit} en ${planName}. Ver condiciones del plan`}
    >
      <span className={classes.heroPromoPillText}>
        {promotion.displayName} · <strong className={classes.heroPromoPillEmphasis}>{benefit}</strong> en {planName}
      </span>
    </a>
  );
}