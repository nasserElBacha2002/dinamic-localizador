import type { CatalogBoundMutation } from "../../../utils/billing-commercial-admin-request-key";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";
import { boundFinancialCompanyMatchesScope } from "./company-financial-bound-retry";
import {
  financialBoundMatchesResource,
  type FinancialAdminOperation,
} from "./company-financial-bound-mutation";

export type FinancialIntentAuthScope = {
  userId: string | null | undefined;
  isPlatformAdmin: boolean;
};

function financialIntentAuthorized(auth: FinancialIntentAuthScope | undefined): boolean {
  if (!auth) {
    return true;
  }
  return Boolean(auth.isPlatformAdmin && auth.userId);
}

export function financialUncertainBound(
  scopeCompanyId: string | null,
  intent: CatalogMutationIntentHandle,
  operation: FinancialAdminOperation,
  auth?: FinancialIntentAuthScope,
): CatalogBoundMutation | null {
  if (!financialIntentAuthorized(auth)) {
    return null;
  }
  if (intent.peekOutcome() !== "uncertain") {
    return null;
  }
  const bound = intent.peekBoundMutation();
  if (!bound || bound.operation !== operation) {
    return null;
  }
  if (!boundFinancialCompanyMatchesScope(bound, scopeCompanyId)) {
    return null;
  }
  return bound;
}

export function shouldMountFinancialDialog(
  open: boolean,
  scopeCompanyId: string | null,
  operation: FinancialAdminOperation,
  intent: CatalogMutationIntentHandle,
  auth?: FinancialIntentAuthScope,
): boolean {
  if (open) {
    return true;
  }
  const bound = financialUncertainBound(scopeCompanyId, intent, operation, auth);
  return bound?.operation === operation;
}

export function financialDialogPendingBound(
  uncertain: boolean,
  intent: CatalogMutationIntentHandle,
  operation: FinancialAdminOperation,
  resourceId: string,
): { bound: CatalogBoundMutation | null; canRetryBound: boolean } {
  const bound = uncertain ? intent.peekBoundMutation() : null;
  const canRetryBound = financialBoundMatchesResource(bound, operation, resourceId);
  return {
    bound: canRetryBound ? bound : null,
    canRetryBound,
  };
}