export type PublicRegistrationConflictResolution =
  | { action: "refresh_offer"; userMessage: string }
  | { action: "restart_plan"; userMessage: string };

const OFFER_REFRESH_CODES = new Set(["PUBLIC_OFFER_PRICE_CHANGED"]);

const PLAN_RESTART_CODES = new Set([
  "PUBLIC_OFFER_PLAN_UNAVAILABLE",
  "PUBLIC_OFFER_TIER_UNAVAILABLE",
  "PUBLIC_OFFER_PRICE_UNAVAILABLE",
]);

export function resolvePublicRegistrationConflict(
  code: string | undefined,
): PublicRegistrationConflictResolution | null {
  if (!code) {
    return null;
  }
  if (OFFER_REFRESH_CODES.has(code)) {
    return {
      action: "refresh_offer",
      userMessage:
        "Las condiciones comerciales cambiaron. Revisá el resumen actualizado antes de continuar.",
    };
  }
  if (PLAN_RESTART_CODES.has(code)) {
    return {
      action: "restart_plan",
      userMessage: "La oferta seleccionada ya no está disponible. Elegí otra combinación de plan.",
    };
  }
  return null;
}