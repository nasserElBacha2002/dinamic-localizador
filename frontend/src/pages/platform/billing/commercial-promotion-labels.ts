import type { BillingCommercialPromotionStatus } from "../../../types/billing-commercial-promotion";
import type { StatusBadgeTone } from "../../../design-system/components/StatusBadge";

export function formatPromotionStatus(status: BillingCommercialPromotionStatus | string): string {
  switch (status) {
    case "DRAFT":
      return "Borrador";
    case "ACTIVE":
      return "Activa";
    case "PAUSED":
      return "Pausada";
    case "EXPIRED":
      return "Finalizada";
    case "ARCHIVED":
      return "Archivada";
    case "PENDING":
      return "Pendiente";
    case "TRIAL":
      return "Prueba";
    case "AWAITING_ACCEPTANCE":
      return "Aceptación pendiente";
    case "BONIFIED":
      return "Bonificada";
    case "PAID_COMMITMENT":
      return "Compromiso pago";
    case "COMPLETED":
      return "Completada";
    case "CANCELLED":
      return "Cancelada";
    default:
      return status;
  }
}

export function promotionStatusTone(status: BillingCommercialPromotionStatus | string): StatusBadgeTone {
  if (status === "ACTIVE" || status === "PAID_COMMITMENT") {
    return "success";
  }
  if (status === "DRAFT" || status === "PENDING" || status === "AWAITING_ACCEPTANCE") {
    return "warning";
  }
  if (status === "PAUSED" || status === "CANCELLED" || status === "EXPIRED") {
    return "neutral";
  }
  if (status === "TRIAL" || status === "BONIFIED") {
    return "neutral";
  }
  return "neutral";
}

export function formatPromotionStageKind(kind: string): string {
  switch (kind) {
    case "TRIAL_NO_COMMITMENT":
      return "Prueba sin compromiso";
    case "BONIFIED":
      return "Bonificado";
    case "PAID_COMMITMENT":
      return "Período pago";
    default:
      return kind;
  }
}