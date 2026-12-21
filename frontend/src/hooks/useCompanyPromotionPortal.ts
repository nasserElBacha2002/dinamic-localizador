import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCompanyPromotionPortalContext,
  recordCompanyPromotionAcceptance,
} from "../api/billing-commercial-promotion.api";
import type { RecordPromotionAcceptanceInput } from "../types/billing-commercial-promotion";
import { useCompanyFinancialPortalAuthScope } from "./useCompanyFinancialPortal";

export function useCompanyPromotionPortalContext(companyId: string | undefined) {
  const authScope = useCompanyFinancialPortalAuthScope();
  const allowed = authScope[4] === "allowed";
  return useQuery({
    queryKey: [...authScope, "promotion-portal-context", companyId],
    queryFn: () => getCompanyPromotionPortalContext(companyId!),
    enabled: Boolean(companyId) && allowed,
  });
}

export function useRecordCompanyPromotionAcceptance(companyId: string | undefined) {
  const queryClient = useQueryClient();
  const authScope = useCompanyFinancialPortalAuthScope();
  return useMutation({
    mutationFn: (input: { adhesionId: string; body: RecordPromotionAcceptanceInput }) =>
      recordCompanyPromotionAcceptance(companyId!, input.adhesionId, input.body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: authScope });
      await queryClient.invalidateQueries({ queryKey: ["company-commercial-workspace"] });
    },
  });
}