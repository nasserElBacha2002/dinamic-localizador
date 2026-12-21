import { LANDING_INTERNAL_LINKS } from "./landing-editorial";

export const LAUNCH_PROMOTION_LANDING_SEO = {
  pathname: "/lanzamiento-argentina-2027/",
  title: "Lanzamiento Argentina 2027 — Dinamic Operations",
  description:
    "Oferta promocional de adhesión con etapas comerciales autorizadas por el motor de facturación de Dinamic Operations. Distinta de la prueba gratuita estándar de 15 días.",
  canonicalUrl: "https://dinamicoperations.com/lanzamiento-argentina-2027/",
} as const;

export const LAUNCH_PROMOTION_LANDING_HERO = {
  eyebrow: "Campaña comercial",
  title: LAUNCH_PROMOTION_LANDING_SEO.title,
  lead:
    "Cuando la campaña está publicada y el registro promocional está operativo, la oferta se obtiene del mismo endpoint público que la landing principal.",
  trialLink: {
    href: LANDING_INTERNAL_LINKS.solicitarDemo,
    label: "Solicitar demo",
  },
  standardTrialNote:
    "La prueba gratuita estándar (15 días) sigue disponible por su flujo dedicado y no reemplaza esta adhesión promocional.",
} as const;