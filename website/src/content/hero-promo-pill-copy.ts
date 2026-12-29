import type { PublicLaunchPromotion } from "../api/public-launch-promotion.api";
import { formatFreeMonths } from "../utils/public-commercial-labels";

/** Etiqueta corta en viewport móvil (≤767px): una línea sin desbordar ≥320px. */
export function buildHeroPromoPillCompactLabel(promotion: PublicLaunchPromotion): string {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";
  const shortName = promotion.displayName.includes("2027")
    ? "Lanzamiento 2027"
    : promotion.displayName.replace(/\s+Argentina\s+/i, " ").trim();
  return `${shortName} · ${benefit}`;
}

export function buildHeroPromoPillFullLabel(
  promotion: PublicLaunchPromotion,
  planName: string,
): string {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";
  return `${promotion.displayName} · ${benefit} en ${planName}`;
}

export function buildHeroPromoPillAriaLabel(
  promotion: PublicLaunchPromotion,
  planName: string,
): string {
  const benefit = formatFreeMonths(promotion.stages) ?? "Conocé la oferta";
  return `${promotion.displayName}: ${benefit} en ${planName}. Ver condiciones del plan`;
}