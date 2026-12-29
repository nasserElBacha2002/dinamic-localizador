import { FAQ_TRIAL_LIMITS, formatTrialOfferOneLiner } from "./trial-includes";

const FAQ_DEMO_CTA_LABEL = "Solicitá una demo";
const LINK_SOLICITAR_DEMO = "/#solicitar-demo";
const LINK_LANZAMIENTO = "/lanzamiento-argentina-2027/";

type FaqAnswerSegment =
  | { type: "text"; value: string }
  | { type: "link"; href: string; label: string };

/** Una línea — demo guiada (formulario / reunión). */
export const DEMO_OFFER_ONE_LINER =
  "Demo: coordinamos una reunión y te mostramos tu operación en el producto." as const;

export { TRIAL_WHATSAPP_INCLUDED_LINE, formatTrialOfferOneLiner } from "./trial-includes";

/** Etapas Argentina 2027 alineadas al fixture y al flujo de registro promocional. */
export const LAUNCH_PROMOTION_VS_TRIAL_LINE =
  "La promoción Argentina 2027 aplica al Plan Lanzamiento cuando está publicada en el sitio: el primer mes es sin compromiso; los 2 meses bonificados requieren aceptar el compromiso de 12 meses pagos." as const;

export function standardTrialVsLaunchPromotionFaqAnswer(
  durationDays: number = FAQ_TRIAL_LIMITS.durationDays,
): readonly FaqAnswerSegment[] {
  return [
    {
      type: "text",
      value: `${formatTrialOfferOneLiner(durationDays)} ${LAUNCH_PROMOTION_VS_TRIAL_LINE} `,
    },
    {
      type: "link",
      href: LINK_LANZAMIENTO,
      label: "Ver condiciones de la campaña",
    },
    { type: "text", value: "." },
  ];
}

export function tryBeforeContractingFaqAnswer(
  durationDays: number = FAQ_TRIAL_LIMITS.durationDays,
): readonly FaqAnswerSegment[] {
  return [
    {
      type: "text",
      value: `Sí. ${DEMO_OFFER_ONE_LINER} ${formatTrialOfferOneLiner(durationDays)} `,
    },
    { type: "link", href: LINK_SOLICITAR_DEMO, label: FAQ_DEMO_CTA_LABEL },
    { type: "text", value: "." },
  ];
}
