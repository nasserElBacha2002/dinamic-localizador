import type { PublicCommercialTrialLimits } from "../types/public-commercial-catalog";

export const TRIAL_WHATSAPP_INCLUDED_LINE =
  "Registro de asistencia por WhatsApp incluido en la prueba" as const;

type TrialIncludesLimits = Omit<PublicCommercialTrialLimits, "requiresPaymentMethod" | "registrationAvailable">;

// Public limits used in the static FAQ before the live commercial catalog is available.
export const FAQ_TRIAL_LIMITS = {
  durationDays: 15,
  seatMax: 12,
  locationMax: 4,
  whatsappDailyTurns: 15,
  whatsappWeeklyTurns: 45,
  whatsappDailyOutbounds: 25,
  whatsappWeeklyOutbounds: 75,
} satisfies TrialIncludesLimits;

export function formatTrialOfferOneLiner(durationDays: number): string {
  if (durationDays <= 0) {
    return "Probá gratis con registro propio, sin tarjeta.";
  }
  return `Probá gratis: ${durationDays} días de uso real con registro propio, sin tarjeta.`;
}

export function trialIncludeLines(limits: TrialIncludesLimits): string[] {
  return [
    ...(limits.durationDays > 0 ? [`${limits.durationDays} días de prueba gratis`] : []),
    `Hasta ${limits.seatMax} colaboradores`,
    `Hasta ${limits.locationMax} ubicaciones operativas`,
    TRIAL_WHATSAPP_INCLUDED_LINE,
  ];
}
