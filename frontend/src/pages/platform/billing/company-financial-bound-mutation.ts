import type {
  BillingCatalogAdminOperation,
  CatalogBoundMutation,
} from "../../../utils/billing-commercial-admin-request-key";

export type FinancialAdminOperation = "REGISTER_FINANCIAL_PAYMENT" | "REGISTER_FINANCIAL_REVERSAL";

export function financialPaymentResourceId(companyId: string, obligationId: string): string {
  return `${companyId}:${obligationId}`;
}

export function financialReversalResourceId(
  companyId: string,
  obligationId: string,
  paymentMovementId: string,
): string {
  return `${companyId}:${obligationId}:${paymentMovementId}`;
}

export function financialBoundCompanyId(bound: CatalogBoundMutation): string | null {
  const parts = bound.resourceId.split(":");
  return parts[0]?.trim() ? parts[0]! : null;
}

export function financialBoundMatchesResource(
  bound: CatalogBoundMutation | null | undefined,
  operation: FinancialAdminOperation,
  resourceId: string,
): bound is CatalogBoundMutation {
  return Boolean(bound && bound.operation === operation && bound.resourceId === resourceId);
}

export function isFinancialAdminOperation(
  operation: BillingCatalogAdminOperation,
): operation is FinancialAdminOperation {
  return operation === "REGISTER_FINANCIAL_PAYMENT" || operation === "REGISTER_FINANCIAL_REVERSAL";
}