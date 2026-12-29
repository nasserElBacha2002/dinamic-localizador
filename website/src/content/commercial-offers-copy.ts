type FaqAnswerSegment =
  | { type: "text"; value: string }
  | { type: "link"; href: string; label: string };

/** Una línea — demo guiada (formulario / reunión). */
export const DEMO_OFFER_ONE_LINER =
  "Demo: coordinamos una reunión y te mostramos tu operación en el producto." as const;

/** Una línea — prueba autogestionada de 15 días. */
export const TRIAL_OFFER_ONE_LINER =
  "Probá gratis: 15 días de uso real con registro propio, sin tarjeta." as const;

export { TRIAL_WHATSAPP_INCLUDED_LINE } from "./trial-includes";

const FAQ_DEMO_CTA_LABEL = "Solicitá una demo";
const LINK_SOLICITAR_DEMO = "/#solicitar-demo";
const LINK_LANZAMIENTO = "/lanzamiento-argentina-2027/";

/** Etapas del fixture Argentina 2027 (sin alterar condiciones ni registro promocional). */
export const LAUNCH_PROMOTION_VS_TRIAL_LINE =
  "La promoción Argentina 2027 es una adhesión que solo aparece cuando está publicada en el sitio: mes 1 de prueba sin compromiso, 2 meses bonificados y 12 meses de abono del plan elegido." as const;

export function standardTrialVsLaunchPromotionFaqAnswer(): readonly FaqAnswerSegment[] {
  return [
    {
      type: "text",
      value: `${TRIAL_OFFER_ONE_LINER} ${LAUNCH_PROMOTION_VS_TRIAL_LINE} `,
    },
    {
      type: "link",
      href: LINK_LANZAMIENTO,
      label: "Ver condiciones de la campaña",
    },
    { type: "text", value: "." },
  ];
}

export function tryBeforeContractingFaqAnswer(): readonly FaqAnswerSegment[] {
  return [
    {
      type: "text",
      value: `Sí. ${DEMO_OFFER_ONE_LINER} ${TRIAL_OFFER_ONE_LINER} `,
    },
    { type: "link", href: LINK_SOLICITAR_DEMO, label: FAQ_DEMO_CTA_LABEL },
    { type: "text", value: "." },
  ];
}