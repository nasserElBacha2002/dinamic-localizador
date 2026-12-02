import type { BillingCatalogAdminOperation, CatalogBoundMutation } from "../../../utils/billing-commercial-admin-request-key";
import type { CatalogMutationIntentHandle } from "./use-catalog-mutation-intent";
import type { BillingSubscriptionTerm, CompanyCommercialContractView } from "../../../types/billing-company-commercial";
import { catalogBoundMatchesResource } from "./catalog-bound-mutation";
import { companyCommercialResourceId, parseCompanyCommercialResourceId } from "./company-commercial-bound-mutation";

export function companyCommercialUncertainBound(
  companyId: string | null,
  intent: CatalogMutationIntentHandle,
): CatalogBoundMutation | null {
  if (!companyId || intent.peekOutcome() !== "uncertain") {
    return null;
  }
  const bound = intent.peekBoundMutation();
  if (!bound) {
    return null;
  }
  const { companyId: boundCompanyId } = parseCompanyCommercialResourceId(bound.resourceId);
  if (boundCompanyId !== companyId) {
    return null;
  }
  return bound;
}

export function shouldMountCompanyCommercialDialog(
  open: boolean,
  companyId: string | null,
  operation: BillingCatalogAdminOperation,
  intent: CatalogMutationIntentHandle,
): boolean {
  if (!companyId) {
    return false;
  }
  if (open) {
    return true;
  }
  const bound = companyCommercialUncertainBound(companyId, intent);
  return bound?.operation === operation;
}

export function resolveDialogResourceId(
  companyId: string,
  subscriptionId: string | null | undefined,
  uncertain: boolean,
  bound: CatalogBoundMutation | null,
  operation: BillingCatalogAdminOperation,
): string {
  if (uncertain && bound?.operation === operation && catalogBoundMatchesResource(bound, operation, bound.resourceId)) {
    return bound.resourceId;
  }
  return companyCommercialResourceId(companyId, subscriptionId);
}

export function resolveSubscriptionTerms(
  contracts: CompanyCommercialContractView | undefined,
  subscriptionId: string,
): BillingSubscriptionTerm | null {
  if (!contracts) {
    return null;
  }
  if (contracts.currentSubscription?.id === subscriptionId && contracts.currentTerms) {
    return contracts.currentTerms;
  }
  const active = contracts.termsHistory.find(
    (term) => term.billingSubscriptionId === subscriptionId && term.cancelledAt == null,
  );
  if (active) {
    return active;
  }
  return (
    contracts.termsHistory.find((term) => term.billingSubscriptionId === subscriptionId) ?? null
  );
}

export function resolveSubscriptionLabel(
  contracts: CompanyCommercialContractView | undefined,
  subscriptionId: string,
): string {
  const subscription = contracts?.subscriptions.find((row) => row.id === subscriptionId);
  if (!subscription) {
    return subscriptionId;
  }
  return `${subscription.id.slice(0, 8)}… (${subscription.subscriptionStatus})`;
}