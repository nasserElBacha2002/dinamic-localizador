import { deriveCommercialOperationalPolicy } from "./commercial-operational-policy";
import { useCompanyCommercialWorkspace } from "./useCompanyCommercialWorkspace";

export function useCommercialOperationalPolicy() {
  const workspaceQuery = useCompanyCommercialWorkspace();
  return deriveCommercialOperationalPolicy(
    workspaceQuery.data?.billingPolicy.operationalRestriction,
    workspaceQuery.isSuccess,
  );
}
