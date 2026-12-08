import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createBillingPlan,
  createBillingPlanTier,
  getCommercialCatalog,
  listBillingTierPriceHistory,
  publishBillingCatalogPrice,
  updateBillingPlan,
  updateBillingPlanTier,
} from "../api/billing-commercial-catalog.api";
import type {
  CreateBillingPlanInput,
  CreateBillingPlanTierInput,
  ListCommercialCatalogQuery,
  PublishBillingCatalogPriceInput,
  UpdateBillingPlanInput,
  UpdateBillingPlanTierInput,
} from "../types/billing-commercial-catalog";
import { QUERY_STALE_TIMES } from "../lib/query-stale-times";
import { useAuth } from "./useAuth";

const catalogKey = (query?: ListCommercialCatalogQuery) =>
  ["platform-billing-commercial-catalog", query?.at ?? null, query?.activeOnly ?? null] as const;

const tierPriceHistoryKey = (tierId: string | null) =>
  ["platform-billing-tier-price-history", tierId] as const;

export function useCommercialCatalog(query?: ListCommercialCatalogQuery, enabled = true) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  return useQuery({
    queryKey: catalogKey(query),
    queryFn: () => getCommercialCatalog(query),
    enabled: enabled && !authLoading && isPlatformAdmin,
    // DIN-595 (Q-42): se comparte entre vistas; las mutaciones del catálogo lo invalidan.
    staleTime: QUERY_STALE_TIMES.commercialCatalog,
  });
}

export function useBillingTierPriceHistory(tierId: string | null, enabled = true) {
  const { user, isLoading: authLoading } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  return useQuery({
    queryKey: tierPriceHistoryKey(tierId),
    queryFn: () => listBillingTierPriceHistory(tierId!),
    enabled: enabled && Boolean(tierId) && !authLoading && isPlatformAdmin,
  });
}

function useInvalidateCatalog(queryClient: ReturnType<typeof useQueryClient>) {
  return async (tierId?: string) => {
    await queryClient.invalidateQueries({ queryKey: ["platform-billing-commercial-catalog"] });
    if (tierId) {
      await queryClient.invalidateQueries({ queryKey: tierPriceHistoryKey(tierId) });
    }
  };
}

export function useCreateBillingPlan() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCatalog(queryClient);
  return useMutation({
    mutationFn: (input: CreateBillingPlanInput) => createBillingPlan(input),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useUpdateBillingPlan() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCatalog(queryClient);
  return useMutation({
    mutationFn: ({ planId, input }: { planId: string; input: UpdateBillingPlanInput }) =>
      updateBillingPlan(planId, input),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useCreateBillingPlanTier() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCatalog(queryClient);
  return useMutation({
    mutationFn: ({ planId, input }: { planId: string; input: CreateBillingPlanTierInput }) =>
      createBillingPlanTier(planId, input),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useUpdateBillingPlanTier() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCatalog(queryClient);
  return useMutation({
    mutationFn: ({ tierId, input }: { tierId: string; input: UpdateBillingPlanTierInput }) =>
      updateBillingPlanTier(tierId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.tierId);
    },
  });
}

export function usePublishBillingCatalogPrice() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCatalog(queryClient);
  return useMutation({
    mutationFn: ({ tierId, input }: { tierId: string; input: PublishBillingCatalogPriceInput }) =>
      publishBillingCatalogPrice(tierId, input),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.tierId);
    },
  });
}