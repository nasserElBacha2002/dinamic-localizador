import { useQuery } from "@tanstack/react-query";
import { getCompanyCommercialWorkspace } from "../api/company-commercial-workspace.api";
import { shouldRetryRequest } from "../lib/query-client";
import { QUERY_STALE_TIMES } from "../lib/query-stale-times";
import { useAuth } from "./useAuth";
import { useCompany } from "./useCompany";
import { useCompanyPermissions } from "./useCompanyUsers";

const workspaceKey = (
  userId: string | undefined,
  companyId: string | null,
  role: string | null | undefined,
  canViewCommercialWorkspace: boolean,
  canViewFinancialAmounts: boolean,
) =>
  [
    "company-commercial-workspace",
    userId ?? "anonymous",
    companyId,
    role ?? "none",
    canViewCommercialWorkspace ? "allowed" : "denied",
    canViewFinancialAmounts ? "amounts" : "no-amounts",
  ] as const;

export function useCompanyCommercialWorkspace() {
  const { user, isLoading: authLoading } = useAuth();
  const { activeCompany, isReady } = useCompany();
  const permissionsQuery = useCompanyPermissions();
  const companyId = activeCompany?.companyId ?? null;
  const canViewCommercialWorkspace =
    permissionsQuery.data?.permissions.includes("company:settings:update") ?? false;

  return useQuery({
    queryKey: workspaceKey(
      user?.id,
      companyId,
      activeCompany?.role,
      canViewCommercialWorkspace,
      canViewCommercialWorkspace,
    ),
    queryFn: () => getCompanyCommercialWorkspace(companyId!),
    enabled: Boolean(companyId) && isReady && !authLoading,
    retry: shouldRetryRequest,
    staleTime: QUERY_STALE_TIMES.commercialWorkspace,
    refetchOnWindowFocus: true,
  });
}
