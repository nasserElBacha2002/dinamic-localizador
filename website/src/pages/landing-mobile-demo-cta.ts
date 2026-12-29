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

export function listLandingMobileDemoNavLinks(container: ParentNode): HTMLAnchorElement[] {
  return Array.from(container.querySelectorAll('main a[href="#solicitar-demo"], footer a[href="#solicitar-demo"]')).filter(
    (link): link is HTMLAnchorElement =>
      link instanceof HTMLAnchorElement && link.textContent?.trim() === "Solicitá una demo",
  );
}