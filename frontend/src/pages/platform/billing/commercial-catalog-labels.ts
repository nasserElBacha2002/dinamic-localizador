import type {
  BillingPeriod,
  BillingPlanKind,
  BillingPriceKind,
} from "../../../types/billing-commercial-catalog";
import type { CatalogPriceLifecycle } from "../../../utils/billing-commercial-catalog-price-lifecycle";

const PLAN_KIND_LABEL: Record<BillingPlanKind, string> = {
  STANDARD: "Estándar",
  CUSTOM: "Personalizado",
};

const PERIOD_LABEL: Record<BillingPeriod, string> = {
  MONTHLY: "Mensual",
  YEARLY: "Anual",
};

const PRICE_KIND_LABEL: Record<BillingPriceKind, string> = {
  REGULAR: "Regular",
  PROMOTIONAL: "Promocional",
};

const LIFECYCLE_LABEL: Record<CatalogPriceLifecycle, string> = {
  current: "Vigente",
  future: "Futura",
  expired: "Vencida",
};

const LIFECYCLE_TONE: Record<CatalogPriceLifecycle, "success" | "warning" | "neutral"> = {
  current: "success",
  future: "warning",
  expired: "neutral",
};

export function formatPlanKind(kind: BillingPlanKind): string {
  return PLAN_KIND_LABEL[kind] ?? kind;
}

export function formatBillingPeriod(period: BillingPeriod): string {
  return PERIOD_LABEL[period] ?? period;
}

export function formatPriceKind(kind: BillingPriceKind): string {
  return PRICE_KIND_LABEL[kind] ?? kind;
}

export function formatPriceLifecycle(lifecycle: CatalogPriceLifecycle): string {
  return LIFECYCLE_LABEL[lifecycle];
}

export function priceLifecycleTone(lifecycle: CatalogPriceLifecycle): "success" | "warning" | "neutral" {
  return LIFECYCLE_TONE[lifecycle];
}

export function formatSeatCapacity(seatMin: number, seatMax: number | null): string {
  if (seatMax === null) {
    return `${seatMin}+ (máx. ilimitado)`;
  }
  if (seatMin === seatMax) {
    return `${seatMin}`;
  }
  return `${seatMin}–${seatMax}`;
}

export function formatCatalogAmount(amount: string, currency: string): string {
  return `${amount} ${currency.toUpperCase()}`;
}

export const CATALOG_CONTRACT_NOTICE =
  "Los cambios en este catálogo no modifican las condiciones de contratos existentes. Solo aplican a nuevas contrataciones o futuras versiones de precio según vigencia.";