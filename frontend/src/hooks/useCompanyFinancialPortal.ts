import { useQuery } from "@tanstack/react-query";
import {
  getCompanyFinancialPortalBankInstructions,
  getCompanyFinancialPortalObligationDetail,
  getCompanyFinancialPortalSummary,
  listCompanyFinancialPortalObligations,
} from "../api/company-financial-portal.api";
import { shouldRetryRequest } from "../lib/query-client";
import { QUERY_STALE_TIMES } from "../lib/query-stale-times";
import type { BillingFinancialObligationStatus } from "../types/billing-financial-admin";
import { useAuth } from "./useAuth";
import { useCompany } from "./useCompany";
import { useCompanyPermissions } from "./useCompanyUsers";
import {
  companyFinancialPortalAuthScope,
  companyFinancialPortalBankInstructionsKey,
  companyFinancialPortalObligationDetailKey,
  companyFinancialPortalObligationsKey,
  companyFinancialPortalSummaryKey,
} from "./company-financial-portal-query-keys";

export function useCompanyFinancialPortalAuthScope() {
  const { user } = useAuth();
  const { activeCompany } = useCompany();
  const permissionsQuery = useCompanyPermissions();
  const canAccessFinancialPortal =
    permissionsQuery.data?.permissions.includes("company:settings:update") ?? false;
  return companyFinancialPortalAuthScope(
    user?.id,
    activeCompany?.companyId ?? null,
    activeCompany?.role,
    canAccessFinancialPortal,
  );
}

export function useCompanyFinancialPortalSummary(enabled = true) {
  const authScope = useCompanyFinancialPortalAuthScope();
  const companyId = authScope[2];
  return useQuery({
    queryKey: companyFinancialPortalSummaryKey(authScope),
    queryFn: () => getCompanyFinancialPortalSummary(companyId === "none" ? "" : companyId),
    enabled: enabled && companyId !== "none" && authScope[4] === "allowed",
    retry: shouldRetryRequest,
    staleTime: QUERY_STALE_TIMES.commercialWorkspace,
    refetchOnWindowFocus: true,
  });
}

export function useCompanyFinancialPortalObligations(
  filters?: {
    currency?: string;
    status?: BillingFinancialObligationStatus;
    limit?: number;
    offset?: number;
  },
  enabled = true,
) {
  const authScope = useCompanyFinancialPortalAuthScope();
  const companyId = authScope[2];
  return useQuery({
    queryKey: companyFinancialPortalObligationsKey(authScope, filters),
    queryFn: () =>
      listCompanyFinancialPortalObligations(companyId === "none" ? "" : companyId, filters),
    enabled: enabled && companyId !== "none" && authScope[4] === "allowed",
    retry: shouldRetryRequest,
    staleTime: QUERY_STALE_TIMES.commercialWorkspace,
    refetchOnWindowFocus: true,
  });
}

export function useCompanyFinancialPortalObligationDetail(obligationId: string | null, enabled = true) {
  const authScope = useCompanyFinancialPortalAuthScope();
  const companyId = authScope[2];
  return useQuery({
    queryKey: companyFinancialPortalObligationDetailKey(authScope, obligationId),
    queryFn: () =>
      getCompanyFinancialPortalObligationDetail(
        companyId === "none" ? "" : companyId,
        obligationId!,
      ),
    enabled: enabled && companyId !== "none" && Boolean(obligationId) && authScope[4] === "allowed",
    retry: shouldRetryRequest,
    staleTime: QUERY_STALE_TIMES.commercialWorkspace,
    refetchOnWindowFocus: true,
  });
}

export function useCompanyFinancialPortalBankInstructions(enabled = true) {
  const authScope = useCompanyFinancialPortalAuthScope();
  const companyId = authScope[2];
  return useQuery({
    queryKey: companyFinancialPortalBankInstructionsKey(authScope),
    queryFn: () => getCompanyFinancialPortalBankInstructions(companyId === "none" ? "" : companyId),
    enabled: enabled && companyId !== "none" && authScope[4] === "allowed",
    retry: shouldRetryRequest,
    staleTime: QUERY_STALE_TIMES.commercialWorkspace,
    refetchOnWindowFocus: true,
  });
}