import type { CatalogBoundMutation } from "../../../utils/billing-commercial-admin-request-key";
import type {
  RegisterFinancialPaymentInput,
  RegisterFinancialReversalInput,
} from "../../../types/billing-financial-admin";
import {
  financialBoundCompanyId,
  financialPaymentResourceId,
  financialReversalResourceId,
  type FinancialAdminOperation,
} from "./company-financial-bound-mutation";

export function parseFinancialPaymentResource(
  resourceId: string,
): { companyId: string; obligationId: string } | null {
  const [companyId, obligationId] = resourceId.split(":");
  if (!companyId || !obligationId) {
    return null;
  }
  return { companyId, obligationId };
}

export function parseFinancialReversalResource(resourceId: string): {
  companyId: string;
  obligationId: string;
  paymentMovementId: string;
} | null {
  const [companyId, obligationId, paymentMovementId] = resourceId.split(":");
  if (!companyId || !obligationId || !paymentMovementId) {
    return null;
  }
  return { companyId, obligationId, paymentMovementId };
}

export function boundFinancialReversalBody(
  bound: CatalogBoundMutation,
  idempotencyKey: string,
): RegisterFinancialReversalInput | null {
  if (bound.operation !== "REGISTER_FINANCIAL_REVERSAL") {
    return null;
  }
  const reason = bound.payload.reversalReason;
  if (typeof reason !== "string" || !reason.trim()) {
    return null;
  }
  return {
    reversalReason: reason.trim(),
    idempotencyKey,
  };
}

export function boundFinancialPaymentBody(
  bound: CatalogBoundMutation,
  idempotencyKey: string,
): RegisterFinancialPaymentInput | null {
  if (bound.operation !== "REGISTER_FINANCIAL_PAYMENT") {
    return null;
  }
  const payload = bound.payload;
  const amount = typeof payload.amount === "string" ? payload.amount : null;
  const currency = typeof payload.currency === "string" ? payload.currency : null;
  const effectiveAt = typeof payload.effectiveAtUtc === "string" ? payload.effectiveAtUtc : null;
  if (!amount || !currency || !effectiveAt) {
    return null;
  }
  return {
    amount,
    currency,
    effectiveAt,
    bankTransferReference:
      typeof payload.bankTransferReference === "string"
        ? payload.bankTransferReference
        : (payload.bankTransferReference as null) ?? null,
    notes: typeof payload.notes === "string" ? payload.notes : (payload.notes as null) ?? null,
    idempotencyKey,
  };
}

export function financialBoundMatchesOperation(
  bound: CatalogBoundMutation | null | undefined,
  operation: FinancialAdminOperation,
): bound is CatalogBoundMutation {
  return Boolean(bound && bound.operation === operation);
}

export function describeFinancialBoundResource(bound: CatalogBoundMutation): string {
  if (bound.operation === "REGISTER_FINANCIAL_PAYMENT") {
    const parts = parseFinancialPaymentResource(bound.resourceId);
    return parts ? `pago (${parts.obligationId})` : "pago financiero";
  }
  const parts = parseFinancialReversalResource(bound.resourceId);
  return parts ? `reversión (${parts.paymentMovementId})` : "reversión financiera";
}

export function financialPaymentResourceIdFromParts(companyId: string, obligationId: string): string {
  return financialPaymentResourceId(companyId, obligationId);
}

export function financialReversalResourceIdFromParts(
  companyId: string,
  obligationId: string,
  paymentMovementId: string,
): string {
  return financialReversalResourceId(companyId, obligationId, paymentMovementId);
}

export function boundFinancialCompanyMatchesScope(
  bound: CatalogBoundMutation,
  scopeCompanyId: string | null,
): boolean {
  const companyId = financialBoundCompanyId(bound);
  if (!companyId) {
    return false;
  }
  if (!scopeCompanyId) {
    return true;
  }
  return companyId === scopeCompanyId;
}