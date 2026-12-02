import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  convertCompanyTrial,
  createCompanyCommercialOnboarding,
  createNegotiatedAgreement,
  extendCompanyTrial,
  extendTemporaryExemption,
  getCompanyCommercialContracts,
  getCompanyCommercialPolicy,
  grantPermanentExemption,
  grantTemporaryExemption,
  listCompanyCommercialBenefits,
  modifyContractualTerms,
  registerCommercialBenefit,
  revokePermanentExemption,
  revokeTemporaryExemption,
} from "../api/billing-company-commercial.api";
import type {
  CommercialOnboardingInput,
  ConvertTrialInput,
  CreateNegotiatedAgreementInput,
  ExtendTemporaryExemptionInput,
  ExtendTrialInput,
  GrantPermanentExemptionInput,
  GrantTemporaryExemptionInput,
  ModifyContractualTermsInput,
  RegisterCommercialBenefitInput,
  RevokePermanentExemptionInput,
  RevokeTemporaryExemptionInput,
} from "../types/billing-company-commercial";
import { useAuth } from "./useAuth";

const contractsKey = (companyId: string | null) => ["platform-billing-company-contracts", companyId] as const;
const benefitsKey = (companyId: string | null) => ["platform-billing-company-benefits", companyId] as const;
const policyKey = (companyId: string | null) => ["platform-billing-company-policy", companyId] as const;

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

export function useCompanyCommercialPolicy(companyId: string | null, enabled = true) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  return useQuery({
    queryKey: policyKey(companyId),
    queryFn: () => getCompanyCommercialPolicy(companyId!),
    enabled: enabled && Boolean(companyId) && !authLoading && isPlatformAdmin,
  });
}

function useInvalidateCompanyCommercial(queryClient: ReturnType<typeof useQueryClient>) {
  return async (companyId: string) => {
    await queryClient.invalidateQueries({ queryKey: contractsKey(companyId) });
    await queryClient.invalidateQueries({ queryKey: benefitsKey(companyId) });
    await queryClient.invalidateQueries({ queryKey: policyKey(companyId) });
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

export function useCreateCompanyCommercialOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CommercialOnboardingInput) => createCompanyCommercialOnboarding(input),
    onSuccess: async (data) => {
      await queryClient.invalidateQueries({ queryKey: policyKey(data.company.id) });
      await queryClient.invalidateQueries({ queryKey: contractsKey(data.company.id) });
    },
  });
}

export function useExtendCompanyTrial() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input: ExtendTrialInput }) =>
      extendCompanyTrial(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useConvertCompanyTrial() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input: ConvertTrialInput }) =>
      convertCompanyTrial(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useGrantPermanentExemption() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input: GrantPermanentExemptionInput }) =>
      grantPermanentExemption(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useGrantTemporaryExemption() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input: GrantTemporaryExemptionInput }) =>
      grantTemporaryExemption(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useExtendTemporaryExemption() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input: ExtendTemporaryExemptionInput }) =>
      extendTemporaryExemption(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useRevokeTemporaryExemption() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input?: RevokeTemporaryExemptionInput }) =>
      revokeTemporaryExemption(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}

export function useRevokePermanentExemption() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCompanyCommercial(queryClient);
  return useMutation({
    mutationFn: ({ companyId, input }: { companyId: string; input: RevokePermanentExemptionInput }) =>
      revokePermanentExemption(companyId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.companyId);
    },
  });
}