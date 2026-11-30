import type { BillingPlanCatalogEntry } from "../../../types/billing-commercial-catalog";

export const COMMERCIAL_CATALOG_PLAN_FILTERS = [
  "all",
  "active",
  "published",
  "unpublished",
] as const;

export type CommercialCatalogPlanFilter = (typeof COMMERCIAL_CATALOG_PLAN_FILTERS)[number];

export const commercialCatalogPlanFilterLabel = (filter: CommercialCatalogPlanFilter): string => {
  switch (filter) {
    case "all":
      return "Todos";
    case "active":
      return "Activos";
    case "published":
      return "Publicados";
    case "unpublished":
      return "No publicados";
    default:
      return "Todos";
  }
};

export function filterCommercialCatalogPlans(
  plans: BillingPlanCatalogEntry[],
  filter: CommercialCatalogPlanFilter,
): BillingPlanCatalogEntry[] {
  if (filter === "all") {
    return plans;
  }
  if (filter === "active") {
    return plans.filter((plan) => plan.isActive);
  }
  if (filter === "published") {
    return plans.filter((plan) => plan.isPublicForNewSubscription);
  }
  return plans.filter((plan) => !plan.isPublicForNewSubscription);
}