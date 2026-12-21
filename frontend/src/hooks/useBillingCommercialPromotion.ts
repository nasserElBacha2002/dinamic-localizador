import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  archiveCommercialPromotion,
  createCommercialPromotion,
  createCompanyPromotionAdhesion,
  getCommercialPromotion,
  updateCommercialPromotionDraft,
  expireCommercialPromotion,
  getCompanyPromotionAdhesion,
  listCommercialPromotions,
  listCompanyPromotionAdhesionEvents,
  listCompanyPromotionAdhesions,
  pauseCommercialPromotion,
  publishCommercialPromotion,
  reconcileCompanyPromotionAdhesion,
  resolveCompanyPromotionCancellation,
  resumeCommercialPromotion,
  setCommercialPromotionPublicWebsite,
} from "../api/billing-commercial-promotion.api";
import type { CreatePromotionAdhesionInput, CreatePromotionInput } from "../types/billing-commercial-promotion";
import { useAuth } from "./useAuth";
import {
  billingCommercialPromotionAuthScope,
  billingCommercialPromotionQueryKeys,
  invalidateBillingCommercialPromotionQueries,
} from "./billing-commercial-promotion-query-keys";

export function useCommercialPromotions(
  status?: string,
  page = 0,
  limit = 25,
  enabled = true,
) {
  const { user, isLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingCommercialPromotionAuthScope(user?.id, isPlatformAdmin, null);
  return useQuery({
    queryKey: billingCommercialPromotionQueryKeys.promotions(auth, status, page, limit),
    queryFn: () => listCommercialPromotions({ status, limit, offset: page * limit }),
    enabled: enabled && !isLoading && isPlatformAdmin,
  });
}

export function useCompanyPromotionAdhesions(companyId: string | null, enabled = true, page = 0) {
  const { user, isLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingCommercialPromotionAuthScope(user?.id, isPlatformAdmin, companyId);
  return useQuery({
    queryKey: billingCommercialPromotionQueryKeys.companyAdhesions(auth, page),
    queryFn: () => listCompanyPromotionAdhesions(companyId!, { limit: 25, offset: page * 25 }),
    enabled: enabled && Boolean(companyId) && !isLoading && isPlatformAdmin,
  });
}

export function useCompanyPromotionAdhesionDetail(
  companyId: string | null,
  adhesionId: string | null,
  enabled = true,
) {
  const { user, isLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingCommercialPromotionAuthScope(user?.id, isPlatformAdmin, companyId);
  return useQuery({
    queryKey: billingCommercialPromotionQueryKeys.adhesionDetail(auth, adhesionId),
    queryFn: () => getCompanyPromotionAdhesion(companyId!, adhesionId!),
    enabled: enabled && Boolean(companyId) && Boolean(adhesionId) && !isLoading && isPlatformAdmin,
  });
}

export function useCompanyPromotionAdhesionEvents(
  companyId: string | null,
  adhesionId: string | null,
  enabled = true,
) {
  const { user, isLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingCommercialPromotionAuthScope(user?.id, isPlatformAdmin, companyId);
  return useQuery({
    queryKey: billingCommercialPromotionQueryKeys.adhesionEvents(auth, adhesionId),
    queryFn: () => listCompanyPromotionAdhesionEvents(companyId!, adhesionId!),
    enabled: enabled && Boolean(companyId) && Boolean(adhesionId) && !isLoading && isPlatformAdmin,
  });
}

export function useCommercialPromotionDetail(promotionId: string | null, enabled = true) {
  const { user, isLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const auth = billingCommercialPromotionAuthScope(user?.id, isPlatformAdmin, null);
  return useQuery({
    queryKey: [...auth, "platform-billing-promotion-detail", promotionId] as const,
    queryFn: () => getCommercialPromotion(promotionId!),
    enabled: enabled && Boolean(promotionId) && !isLoading && isPlatformAdmin,
  });
}

export function useUpdateCommercialPromotionDraft() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const auth = billingCommercialPromotionAuthScope(user?.id, Boolean(user?.isPlatformAdmin), null);
  return useMutation({
    mutationFn: (input: { promotionId: string; body: Omit<CreatePromotionInput, "promotionCode"> }) =>
      updateCommercialPromotionDraft(input.promotionId, input.body),
    onSuccess: async () => {
      await invalidateBillingCommercialPromotionQueries(queryClient, auth);
    },
  });
}

export function useCreateCommercialPromotion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const auth = billingCommercialPromotionAuthScope(user?.id, Boolean(user?.isPlatformAdmin), null);
  return useMutation({
    mutationFn: (input: CreatePromotionInput) => createCommercialPromotion(input),
    onSuccess: async () => {
      await invalidateBillingCommercialPromotionQueries(queryClient, auth);
    },
  });
}

export function usePublishCommercialPromotion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const auth = billingCommercialPromotionAuthScope(user?.id, Boolean(user?.isPlatformAdmin), null);
  return useMutation({
    mutationFn: (promotionId: string) => publishCommercialPromotion(promotionId),
    onSuccess: async () => {
      await invalidateBillingCommercialPromotionQueries(queryClient, auth);
    },
  });
}

export function useSetCommercialPromotionPublicWebsite() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const auth = billingCommercialPromotionAuthScope(user?.id, Boolean(user?.isPlatformAdmin), null);
  return useMutation({
    mutationFn: (input: { promotionId: string; enabled: boolean }) =>
      setCommercialPromotionPublicWebsite(input.promotionId, input.enabled),
    onSuccess: async () => {
      await invalidateBillingCommercialPromotionQueries(queryClient, auth);
    },
  });
}

const catalogMutationScope = (queryClient: ReturnType<typeof useQueryClient>, user: ReturnType<typeof useAuth>["user"]) => {
  const auth = billingCommercialPromotionAuthScope(user?.id, Boolean(user?.isPlatformAdmin), null);
  return () => invalidateBillingCommercialPromotionQueries(queryClient, auth);
};

export function usePauseCommercialPromotion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const invalidate = catalogMutationScope(queryClient, user);
  return useMutation({
    mutationFn: (promotionId: string) => pauseCommercialPromotion(promotionId),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useResumeCommercialPromotion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const invalidate = catalogMutationScope(queryClient, user);
  return useMutation({
    mutationFn: (promotionId: string) => resumeCommercialPromotion(promotionId),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useExpireCommercialPromotion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const invalidate = catalogMutationScope(queryClient, user);
  return useMutation({
    mutationFn: (promotionId: string) => expireCommercialPromotion(promotionId),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useArchiveCommercialPromotion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const invalidate = catalogMutationScope(queryClient, user);
  return useMutation({
    mutationFn: (promotionId: string) => archiveCommercialPromotion(promotionId),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useCreateCompanyPromotionAdhesion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: (input: { companyId: string; body: CreatePromotionAdhesionInput }) =>
      createCompanyPromotionAdhesion(input.companyId, input.body),
    onSuccess: async (_data, variables) => {
      const auth = billingCommercialPromotionAuthScope(
        user?.id,
        Boolean(user?.isPlatformAdmin),
        variables.companyId,
      );
      await invalidateBillingCommercialPromotionQueries(queryClient, auth);
    },
  });
}

export function useResolveCompanyPromotionCancellation() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: (input: {
      companyId: string;
      adhesionId: string;
      idempotencyKey: string;
      reason: string;
    }) =>
      resolveCompanyPromotionCancellation(input.companyId, input.adhesionId, {
        idempotencyKey: input.idempotencyKey,
        reason: input.reason,
      }),
    onSuccess: async (_data, variables) => {
      const auth = billingCommercialPromotionAuthScope(
        user?.id,
        Boolean(user?.isPlatformAdmin),
        variables.companyId,
      );
      await invalidateBillingCommercialPromotionQueries(queryClient, auth);
    },
  });
}

export function useReconcileCompanyPromotionAdhesion() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: (input: { companyId: string; adhesionId: string; dryRun?: boolean }) =>
      reconcileCompanyPromotionAdhesion(input.companyId, input.adhesionId, input.dryRun ?? true),
    onSuccess: async (_data, variables) => {
      const auth = billingCommercialPromotionAuthScope(
        user?.id,
        Boolean(user?.isPlatformAdmin),
        variables.companyId,
      );
      await invalidateBillingCommercialPromotionQueries(queryClient, auth);
    },
  });
}