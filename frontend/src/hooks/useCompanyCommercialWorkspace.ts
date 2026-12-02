import { useQuery } from "@tanstack/react-query";
import { getCompanyCommercialWorkspace } from "../api/company-commercial-workspace.api";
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
    retry: (failureCount, error) => {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 404 || status === 501) {
        return false;
      }
      return failureCount < 1;
    },
    staleTime: 60_000,
  });
}