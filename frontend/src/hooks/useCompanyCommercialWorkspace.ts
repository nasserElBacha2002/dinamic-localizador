import { useQuery } from "@tanstack/react-query";
import { getCompanyCommercialWorkspace } from "../api/company-commercial-workspace.api";
import { shouldRetryRequest } from "../lib/query-client";
import { QUERY_STALE_TIMES } from "../lib/query-stale-times";
import { useAuth } from "./useAuth";
import { useCompany } from "./useCompany";

const workspaceKey = (companyId: string | null) => ["company-commercial-workspace", companyId] as const;

export function useCompanyCommercialWorkspace() {
  const { isLoading: authLoading } = useAuth();
  const { activeCompany, isReady } = useCompany();
  const companyId = activeCompany?.companyId ?? null;

  return useQuery({
    queryKey: workspaceKey(companyId),
    queryFn: () => getCompanyCommercialWorkspace(companyId!),
    enabled: Boolean(companyId) && isReady && !authLoading,
    retry: shouldRetryRequest,
    staleTime: QUERY_STALE_TIMES.commercialWorkspace,
  });
}
