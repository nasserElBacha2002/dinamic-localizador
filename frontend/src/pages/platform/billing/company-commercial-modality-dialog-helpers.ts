import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";
import { formatPlanKind } from "./commercial-catalog-labels";

export function planOptions(catalog: BillingPlanCatalogEntry[]) {
  return catalog
    .filter((plan) => plan.isActive)
    .map((plan) => ({
      value: plan.id,
      label: `${plan.displayName} (${formatPlanKind(plan.planKind)})`,
    }));
}