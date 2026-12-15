import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCompanyFinancialSummary,
  getFinancialObligationDetail,
  listCompanyFinancialObligations,
  listFinancialObligations,
  registerFinancialPayment,
  registerFinancialReversal,
} from "../api/billing-financial-admin.api";
import type {
  ListFinancialObligationsQuery,
  RegisterFinancialPaymentInput,
  RegisterFinancialReversalInput,
} from "../types/billing-financial-admin";
import { useAuth } from "./useAuth";
import {
  billingFinancialAuthScope,
  billingFinancialQueryKeys,
  invalidateBillingFinancialQueries,
} from "./billing-financial-query-keys";

export { billingFinancialAuthScope } from "./billing-financial-query-keys";

export function useFinancialObligations(query: ListFinancialObligationsQuery, enabled = true) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingFinancialAuthScope(user?.id, isPlatformAdmin);
  return useQuery({
    queryKey: billingFinancialQueryKeys.obligations(auth, query),
    queryFn: () => listFinancialObligations(query),
    enabled: enabled && !authLoading && isPlatformAdmin,
  });
}

export function useCompanyFinancialObligations(
  companyId: string | null,
  query: Omit<ListFinancialObligationsQuery, "companyId">,
  enabled = true,
) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingFinancialAuthScope(user?.id, isPlatformAdmin);
  return useQuery({
    queryKey: billingFinancialQueryKeys.companyObligations(auth, companyId, query),
    queryFn: () => listCompanyFinancialObligations(companyId!, query),
    enabled: enabled && Boolean(companyId) && !authLoading && isPlatformAdmin,
  });
}

export function useCompanyFinancialSummary(companyId: string | null, enabled = true) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingFinancialAuthScope(user?.id, isPlatformAdmin);
  return useQuery({
    queryKey: billingFinancialQueryKeys.summary(auth, companyId),
    queryFn: () => getCompanyFinancialSummary(companyId!),
    enabled: enabled && Boolean(companyId) && !authLoading && isPlatformAdmin,
  });
}

export function useFinancialObligationDetail(
  companyId: string | null,
  obligationId: string | null,
  enabled = true,
) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingFinancialAuthScope(user?.id, isPlatformAdmin);
  return useQuery({
    queryKey: billingFinancialQueryKeys.detail(auth, companyId, obligationId),
    queryFn: () => getFinancialObligationDetail(companyId!, obligationId!),
    enabled: enabled && Boolean(companyId) && Boolean(obligationId) && !authLoading && isPlatformAdmin,
  });
}

export function useRegisterFinancialPayment() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: (input: {
      companyId: string;
      obligationId: string;
      body: RegisterFinancialPaymentInput;
    }) => registerFinancialPayment(input.companyId, input.obligationId, input.body),
    onSuccess: async (_data, variables) => {
      const auth = billingFinancialAuthScope(user?.id, Boolean(user?.isPlatformAdmin));
      await invalidateBillingFinancialQueries(queryClient, auth, {
        companyId: variables.companyId,
      });
    },
  });
}

export function useRegisterFinancialReversal() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: (input: {
      companyId: string;
      obligationId: string;
      paymentMovementId: string;
      body: RegisterFinancialReversalInput;
    }) =>
      registerFinancialReversal(
        input.companyId,
        input.obligationId,
        input.paymentMovementId,
        input.body,
      ),
    onSuccess: async (_data, variables) => {
      const auth = billingFinancialAuthScope(user?.id, Boolean(user?.isPlatformAdmin));
      await invalidateBillingFinancialQueries(queryClient, auth, {
        companyId: variables.companyId,
      });
    },
  });
}