import type { BillingPeriod, BillingPlanKind, BillingPriceKind } from "../types/public-commercial-catalog";

const periodLabels: Record<BillingPeriod, string> = {
  MONTHLY: "mensual",
  YEARLY: "anual",
};

export function formatPublicBillingPeriod(period: BillingPeriod): string {
  return periodLabels[period];
}

export function formatPublicPriceKind(kind: BillingPriceKind): string {
  return kind === "PROMOTIONAL" ? "Promoción" : "Precio regular";
}

export function formatPublicAmount(amount: string, currency: string, currencyDisplay: "symbol" | "code" = "symbol"): string {
  const numeric = Number.parseFloat(amount);
  if (!Number.isFinite(numeric)) {
    return `${currency} ${amount}`;
  }
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    currencyDisplay,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function formatPublicPlanKindBadge(planKind: BillingPlanKind): string {
  return planKind === "CUSTOM" ? "A medida" : "Plan estándar";
}

export function formatSeatCapacity(seatMin: number, seatMax: number | null): string {
  if (seatMax == null) {
    return seatMin <= 1 ? "Sin límite de colaboradores" : `Desde ${seatMin} colaboradores`;
  }
  return `Hasta ${seatMax} colaboradores`;
}