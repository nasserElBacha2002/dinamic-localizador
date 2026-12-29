import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import { formatFreeMonths } from "../utils/public-commercial-labels";

export function buildPromotionBarCompactShortName(promotion: PublicLaunchPromotion): string {
  return promotion.displayName.includes("2027")
    ? "Lanzamiento 2027"
    : promotion.displayName.replace(/\s+Argentina\s+/i, " ").trim();
}

export function buildPromotionBarCompactBenefit(promotion: PublicLaunchPromotion): string {
  return formatFreeMonths(promotion.stages) ?? "Conocé la oferta";
}

/** Etiqueta corta en viewport móvil (≤767px), misma tipografía que main. */
export function buildPromotionBarCompactLabel(promotion: PublicLaunchPromotion): string {
  return `${buildPromotionBarCompactShortName(promotion)} · ${buildPromotionBarCompactBenefit(promotion)}`;
}

export function buildPromotionBarAriaLabel(
  promotion: PublicLaunchPromotion,
  planName: string,
): string {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";
  return `${promotion.displayName}: ${benefit} en ${planName}. Ver condiciones del plan`;
}
