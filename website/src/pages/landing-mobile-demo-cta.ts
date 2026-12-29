import type { usePublicCommercialCatalog } from "../hooks/usePublicCommercialCatalog";

type CatalogQuery = ReturnType<typeof usePublicCommercialCatalog>;

/** En móvil ocultamos la banda post-video si hay CTA demo en comercial (plan CUSTOM o fallback sin catálogo). */
export function landingMobileSuppressesVideoDemoCta(catalogQuery: CatalogQuery): boolean {
  if (catalogQuery.isLoading) {
    return false;
  }
  if (catalogQuery.isError || !catalogQuery.enabled) {
    return true;
  }
  if (!catalogQuery.data?.plans.length) {
    return true;
  }
  return catalogQuery.data.plans.some((plan) => plan.planKind === "CUSTOM");
}
