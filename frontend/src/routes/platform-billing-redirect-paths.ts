const INFRA_TAB_REDIRECTS: Record<string, string> = {
  "/platform/servers": "servers",
  "/platform/observability/whatsapp": "whatsapp",
  "/platform/observability/whatsapp/costs": "costs",
  "/platform/observability/system-logs": "system-logs",
};

export function buildLegacyInfrastructureRedirectPath(fromPath: string, search: string): string {
  const tab = INFRA_TAB_REDIRECTS[fromPath] ?? "servers";
  const params = new URLSearchParams(search);
  params.set("tab", tab);
  const query = params.toString();
  return query ? `/platform/infrastructure?${query}` : "/platform/infrastructure";
}

export function buildLegacyCommercialRedirectPath(tab: string, search: string): string {
  const params = new URLSearchParams(search);
  params.set("tab", tab);
  const query = params.toString();
  return query ? `/platform/commercial?${query}` : "/platform/commercial";
}