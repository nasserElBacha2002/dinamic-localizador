import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import { formatFreeMonths } from "../utils/public-commercial-labels";
import {
  buildHeroPromoPillAriaLabel,
  buildHeroPromoPillCompactLabel,
} from "../content/hero-promo-pill-copy";
import classes from "./sections.module.css";

/** Pill de una línea sobre el titular del hero; ancla a la sección comercial / plan. */
export function HeroPromoPill({ promotion, planName }: { promotion: PublicLaunchPromotion; planName: string }) {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";
  const compactLabel = buildHeroPromoPillCompactLabel(promotion);

  return (
    <a
      className={classes.heroPromoPill}
      href="#comercial"
      data-testid="hero-promo-pill"
      aria-label={buildHeroPromoPillAriaLabel(promotion, planName)}
    >
      <span className={classes.heroPromoPillTextCompact} aria-hidden="true">
        {compactLabel}
      </span>
      <span className={classes.heroPromoPillTextFull}>
        {promotion.displayName} · <strong className={classes.heroPromoPillEmphasis}>{benefit}</strong> en {planName}
      </span>
    </a>
  );
}