import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import { createBillingAdminRequestKey } from "../../../utils/billing-commercial-admin-request-key";
import { formatPlanKind } from "./commercial-catalog-labels";

export function createModalityAdminRequestKey(): string {
  return createBillingAdminRequestKey("commercial-modality");
}

export function planOptions(catalog: BillingPlanCatalogEntry[]) {
  return catalog
    .filter((plan) => plan.isActive)
    .map((plan) => ({
      value: plan.id,
      label: `${plan.displayName} (${formatPlanKind(plan.planKind)})`,
    }));
}