import type { BillingFinancialObligationStatus } from "../../../types/billing-financial-admin";
import { normalizeCatalogAmountInput } from "./commercial-catalog-form";

/** Preserves DECIMAL(18,6) string shape for financial displays. */
export function formatFinancialAmount(amount: string, currency: string): string {
  const normalized = normalizeCatalogAmountInput(amount);
  return `${normalized} ${currency.trim().toUpperCase()}`;
}

export function formatFinancialStatus(status: BillingFinancialObligationStatus): string {
  switch (status) {
    case "PENDING":
      return "Pendiente";
    case "PARTIAL":
      return "Parcial";
    case "PAID":
      return "Pagada";
    case "OVERDUE":
      return "Vencida";
    default:
      return status;
  }
}

export function financialStatusTone(
  status: BillingFinancialObligationStatus,
): "success" | "warning" | "danger" | "neutral" {
  switch (status) {
    case "PAID":
      return "success";
    case "PARTIAL":
      return "warning";
    case "OVERDUE":
      return "danger";
  }
  return "neutral";
}