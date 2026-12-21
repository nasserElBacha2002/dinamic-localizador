export const COMMERCIAL_MANAGEMENT_TABS = [
  "summary",
  "catalog",
  "promotions",
  "subscriptions",
  "finance",
] as const;

export type CommercialManagementTab = (typeof COMMERCIAL_MANAGEMENT_TABS)[number];

export const COMMERCIAL_MANAGEMENT_TAB_LABELS: Record<CommercialManagementTab, string> = {
  summary: "Resumen",
  catalog: "Catálogo comercial",
  promotions: "Promociones",
  subscriptions: "Suscripciones y contratos",
  finance: "Finanzas",
};

export const PLATFORM_COMPANY_DETAIL_TABS = [
  "general",
  "settings",
  "users",
  "contract",
  "finance",
] as const;

export type PlatformCompanyDetailTab = (typeof PLATFORM_COMPANY_DETAIL_TABS)[number];

export const PLATFORM_COMPANY_DETAIL_TAB_LABELS: Record<PlatformCompanyDetailTab, string> = {
  general: "General",
  settings: "Configuración",
  users: "Usuarios",
  contract: "Contrato",
  finance: "Finanzas",
};

export const PLATFORM_INFRASTRUCTURE_TABS = ["servers", "whatsapp", "costs", "system-logs"] as const;

export type PlatformInfrastructureTab = (typeof PLATFORM_INFRASTRUCTURE_TABS)[number];

export function parseCommercialManagementTab(value: string | null): CommercialManagementTab {
  if (value && (COMMERCIAL_MANAGEMENT_TABS as readonly string[]).includes(value)) {
    return value as CommercialManagementTab;
  }
  return "summary";
}

export function parsePlatformCompanyDetailTab(value: string | null): PlatformCompanyDetailTab {
  if (value && (PLATFORM_COMPANY_DETAIL_TABS as readonly string[]).includes(value)) {
    return value as PlatformCompanyDetailTab;
  }
  return "general";
}

export function parsePlatformInfrastructureTab(
  value: string | null,
): PlatformInfrastructureTab {
  if (value && (PLATFORM_INFRASTRUCTURE_TABS as readonly string[]).includes(value)) {
    return value as PlatformInfrastructureTab;
  }
  return "servers";
}

export function buildCommercialManagementHref(input: {
  tab?: CommercialManagementTab;
  companyId?: string | null;
}): string {
  const params = new URLSearchParams();
  if (input.tab && input.tab !== "summary") {
    params.set("tab", input.tab);
  }
  if (input.companyId) {
    params.set("companyId", input.companyId);
  }
  const query = params.toString();
  return query ? `/platform/commercial?${query}` : "/platform/commercial";
}

export function buildPlatformCompanyDetailHref(
  companyId: string,
  tab?: PlatformCompanyDetailTab,
): string {
  const params = new URLSearchParams();
  if (tab && tab !== "general") {
    params.set("tab", tab);
  }
  const query = params.toString();
  return query ? `/platform/companies/${companyId}?${query}` : `/platform/companies/${companyId}`;
}