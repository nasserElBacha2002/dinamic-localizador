import type { BillingPeriod, BillingPriceKind } from "../../../types/billing-commercial-catalog";
import type { CommercialBenefitKind } from "../../../types/billing-company-commercial";
import type { CatalogBoundMutation } from "../../../utils/billing-commercial-admin-request-key";
import { formatBillingPeriod, formatPriceKind } from "./commercial-catalog-labels";
import { formatBenefitKind } from "./company-commercial-labels";

function line(label: string, value: unknown): string {
  if (value == null || value === "") {
    return `${label}: —`;
  }
  return `${label}: ${String(value)}`;
}

export function describeBoundCommercialPayloadLines(bound: CatalogBoundMutation): string[] {
  const payload = bound.payload;
  switch (bound.operation) {
    case "CREATE_NEGOTIATED_AGREEMENT":
      return [
        line("Plan", payload.billingPlanId),
        line("Escalón", payload.billingPlanTierId),
        line("Estado suscripción", payload.subscriptionStatus),
        line("Importe acordado", payload.agreedAmount),
        line("Moneda", payload.currency),
        line("Periodicidad", formatBillingPeriod(String(payload.billingPeriod ?? "") as BillingPeriod)),
        line("Vigencia desde", payload.effectiveFrom),
        line("Vigencia hasta", payload.effectiveTo ?? "sin fin"),
        line("Capacidad mín.", payload.seatMin),
        line("Capacidad máx.", payload.seatMax ?? "ilimitado"),
        line("Referencia", payload.commercialReference),
      ];
    case "MODIFY_CONTRACTUAL_TERMS":
      return [
        line("Importe acordado", payload.agreedAmount),
        line("Moneda", payload.currency),
        line("Periodicidad", formatBillingPeriod(String(payload.billingPeriod ?? "") as BillingPeriod)),
        line("Tipo de precio", formatPriceKind(String(payload.priceKind ?? "REGULAR") as BillingPriceKind)),
        line("Vigencia desde", payload.effectiveFrom),
        line("Vigencia hasta", payload.effectiveTo ?? "sin fin"),
        line("Capacidad mín.", payload.seatMin),
        line("Capacidad máx.", payload.seatMax ?? "ilimitado"),
        line("Referencia", payload.commercialReference),
      ];
    case "REGISTER_COMMERCIAL_BENEFIT":
      return [
        line("Tipo", formatBenefitKind(String(payload.benefitKind ?? "") as CommercialBenefitKind)),
        line("Importe final", payload.finalAgreedAmount),
        line("Base", payload.baseAmount),
        line("Descuento %", payload.discountPercent),
        line("Descuento fijo", payload.discountAmount),
        line("Moneda", payload.currency),
        line("Periodicidad", formatBillingPeriod(String(payload.billingPeriod ?? "") as BillingPeriod)),
        line("Vigencia desde", payload.effectiveFrom),
        line("Vigencia hasta", payload.effectiveTo ?? "sin fin"),
        line("Capacidad mín.", payload.seatMin),
        line("Capacidad máx.", payload.seatMax ?? "ilimitado"),
        line("Motivo", payload.reason),
      ];
    default:
      return [line("Operación", bound.operation)];
  }
}