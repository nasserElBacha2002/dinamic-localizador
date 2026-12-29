import { DEMO_OFFER_ONE_LINER, LAUNCH_PROMOTION_VS_TRIAL_LINE } from "./commercial-offers-copy";
import { FAQ_TRIAL_LIMITS, formatTrialOfferOneLiner } from "./trial-includes";
import { LANDING_INTERNAL_LINKS } from "./landing-editorial";

export const LAUNCH_PROMOTION_LANDING_SEO = {
  pathname: "/lanzamiento-argentina-2027/",
  title: "Lanzamiento Argentina 2027 — Dinamic Operations",
  description:
    "Adhesión Lanzamiento Argentina 2027 con etapas comerciales publicadas en el sitio. Distinta de la prueba gratuita estándar de 15 días.",
  canonicalUrl: "https://dinamicoperations.com/lanzamiento-argentina-2027/",
} as const;

export const LAUNCH_PROMOTION_LANDING_HERO = {
  eyebrow: "Campaña comercial",
  title: LAUNCH_PROMOTION_LANDING_SEO.title,
  lead: `${LAUNCH_PROMOTION_VS_TRIAL_LINE} Las condiciones vigentes se muestran en la home y en el registro promocional cuando la campaña está activa.`,
  trialLink: {
    href: LANDING_INTERNAL_LINKS.solicitarDemo,
    label: "Solicitar demo",
  },
  standardTrialNote: `${DEMO_OFFER_ONE_LINER} ${formatTrialOfferOneLiner(FAQ_TRIAL_LIMITS.durationDays)}`,
} as const;
