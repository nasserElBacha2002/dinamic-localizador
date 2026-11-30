import type { BillingSubscriptionStatus, CommercialBenefitKind, CommercialBenefitLifecycle } from "../../../types/billing-company-commercial";
import {
  formatBillingPeriod,
  formatCatalogAmount,
  formatPriceKind,
  formatSeatCapacity,
} from "./commercial-catalog-labels";

const SUBSCRIPTION_STATUS_LABEL: Record<BillingSubscriptionStatus, string> = {
  SCHEDULED: "Programada",
  ACTIVE: "Activa",
  ENDED: "Finalizada",
  CANCELLED: "Cancelada",
};

const SUBSCRIPTION_STATUS_TONE: Record<BillingSubscriptionStatus, "success" | "warning" | "neutral" | "danger"> = {
  SCHEDULED: "warning",
  ACTIVE: "success",
  ENDED: "neutral",
  CANCELLED: "danger",
};

const BENEFIT_KIND_LABEL: Record<CommercialBenefitKind, string> = {
  FIXED_FINAL_AMOUNT: "Importe final acordado",
  PERCENT_DISCOUNT: "Descuento porcentual",
  FIXED_AMOUNT_DISCOUNT: "Descuento fijo",
};

const BENEFIT_LIFECYCLE_LABEL: Record<CommercialBenefitLifecycle, string> = {
  ACTIVE: "Vigente",
  FUTURE: "Futuro",
  ENDED: "Vencido",
};

const BENEFIT_LIFECYCLE_TONE: Record<CommercialBenefitLifecycle, "success" | "warning" | "neutral"> = {
  ACTIVE: "success",
  FUTURE: "warning",
  ENDED: "neutral",
};

export function formatSubscriptionStatus(status: BillingSubscriptionStatus): string {
  return SUBSCRIPTION_STATUS_LABEL[status] ?? status;
}

export function subscriptionStatusTone(
  status: BillingSubscriptionStatus,
): "success" | "warning" | "neutral" | "danger" {
  return SUBSCRIPTION_STATUS_TONE[status] ?? "neutral";
}

export function formatBenefitKind(kind: CommercialBenefitKind): string {
  return BENEFIT_KIND_LABEL[kind] ?? kind;
}

export function formatBenefitLifecycle(lifecycle: CommercialBenefitLifecycle): string {
  return BENEFIT_LIFECYCLE_LABEL[lifecycle];
}

export function benefitLifecycleTone(lifecycle: CommercialBenefitLifecycle): "success" | "warning" | "neutral" {
  return BENEFIT_LIFECYCLE_TONE[lifecycle];
}

export function formatCommercialTermSummary(input: {
  agreedAmount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  seatMin: number;
  seatMax: number | null;
}): string {
  return `${formatCatalogAmount(input.agreedAmount, input.currency)} · ${formatBillingPeriod(input.billingPeriod as never)} · ${formatPriceKind(input.priceKind as never)} · ${formatSeatCapacity(input.seatMin, input.seatMax)}`;
}

export const COMPANY_COMMERCIAL_NOTICE =
  "Las condiciones contractuales solo cambian con revisiones explícitas. Los cambios en el catálogo comercial no alteran contratos vigentes.";