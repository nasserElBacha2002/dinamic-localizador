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
      {promotion.displayName} · <strong>{benefit}</strong> en {planName}
    </a>
  );
}

/** @deprecated Usar HeroPromoPill en el hero (DIN-698). */
export function PromotionBar(props: { promotion: PublicLaunchPromotion; planName: string }) {
  return <HeroPromoPill {...props} />;
}