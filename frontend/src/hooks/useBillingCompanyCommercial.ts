import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createNegotiatedAgreement,
  getCompanyCommercialContracts,
  listCompanyCommercialBenefits,
  modifyContractualTerms,
  registerCommercialBenefit,
} from "../api/billing-company-commercial.api";
import type {
  CreateNegotiatedAgreementInput,
  ModifyContractualTermsInput,
  RegisterCommercialBenefitInput,
} from "../types/billing-company-commercial";
import { useAuth } from "./useAuth";

const contractsKey = (companyId: string | null) => ["platform-billing-company-contracts", companyId] as const;
const benefitsKey = (companyId: string | null) => ["platform-billing-company-benefits", companyId] as const;

export function useCompanyCommercialContracts(companyId: string | null, enabled = true) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  return useQuery({
    queryKey: contractsKey(companyId),
    queryFn: () => getCompanyCommercialContracts(companyId!),
    enabled: enabled && Boolean(companyId) && !authLoading && isPlatformAdmin,
  });
}

export function useCompanyCommercialBenefits(companyId: string | null, enabled = true) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  return useQuery({
    queryKey: benefitsKey(companyId),
    queryFn: () => listCompanyCommercialBenefits(companyId!),
    enabled: enabled && Boolean(companyId) && !authLoading && isPlatformAdmin,
  });
}

function useInvalidateCompanyCommercial(queryClient: ReturnType<typeof useQueryClient>) {
  return async (companyId: string) => {
    await queryClient.invalidateQueries({ queryKey: contractsKey(companyId) });
    await queryClient.invalidateQueries({ queryKey: benefitsKey(companyId) });
  };
}

export function useCreateNegotiatedAgreement() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input: CreateNegotiatedAgreementInput }) =>
      createNegotiatedAgreement(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useModifyContractualTerms() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({
      companyId,
      subscriptionId,
      input,
    }: {
      companyId: string;
      subscriptionId: string;
      input: ModifyContractualTermsInput;
    }) => modifyContractualTerms(companyId, subscriptionId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useRegisterCommercialBenefit() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({
      companyId,
      subscriptionId,
      input,
    }: {
      companyId: string;
      subscriptionId: string;
      input: RegisterCommercialBenefitInput;
    }) => registerCommercialBenefit(companyId, subscriptionId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}