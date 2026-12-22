import type { BillingPeriod, BillingPriceKind } from "../../types/public-commercial";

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
  const formatter = new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    currencyDisplay,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return formatter.format(numeric);
}

export function formatSeatCapacity(seatMin: number, seatMax: number | null): string {
  if (seatMax == null) {
    return `Desde ${seatMin} colaboradores`;
  }
  if (seatMin === seatMax) {
    return `Hasta ${seatMax} colaboradores`;
  }
  return `${seatMin} a ${seatMax} colaboradores`;
}