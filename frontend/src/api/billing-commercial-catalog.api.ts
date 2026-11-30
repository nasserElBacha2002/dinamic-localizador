import { apiClient } from "./client";
import type {
  BillingPlan,
  BillingPlanCatalogEntry,
  BillingPlanPrice,
  BillingPlanTier,
  CreateBillingPlanInput,
  CreateBillingPlanTierInput,
  ListCommercialCatalogQuery,
  PublishBillingCatalogPriceInput,
  UpdateBillingPlanInput,
  UpdateBillingPlanTierInput,
} from "../types/billing-commercial-catalog";

function catalogQueryParams(query?: ListCommercialCatalogQuery): Record<string, string> {
  const params: Record<string, string> = {};
  if (query?.at) {
    params.at = query.at;
  }
  if (query?.activeOnly !== undefined) {
    params.activeOnly = query.activeOnly ? "true" : "false";
  }
  return params;
}

export async function getCommercialCatalog(
  query?: ListCommercialCatalogQuery,
): Promise<BillingPlanCatalogEntry[]> {
  const { data } = await apiClient.get<{ data: BillingPlanCatalogEntry[] }>("platform/billing/catalog", {
    params: catalogQueryParams(query),
  });
  return data.data;
}

export async function createBillingPlan(input: CreateBillingPlanInput): Promise<BillingPlan> {
  const { data } = await apiClient.post<{ data: BillingPlan }>("platform/billing/catalog/plans", input);
  return data.data;
}

export async function updateBillingPlan(planId: string, input: UpdateBillingPlanInput): Promise<BillingPlan> {
  const { data } = await apiClient.patch<{ data: BillingPlan }>(
    `platform/billing/catalog/plans/${planId}`,
    input,
  );
  return data.data;
}

export async function createBillingPlanTier(
  planId: string,
  input: CreateBillingPlanTierInput,
): Promise<BillingPlanTier> {
  const { data } = await apiClient.post<{ data: BillingPlanTier }>(
    `platform/billing/catalog/plans/${planId}/tiers`,
    input,
  );
  return data.data;
}

export async function updateBillingPlanTier(
  tierId: string,
  input: UpdateBillingPlanTierInput,
): Promise<BillingPlanTier> {
  const { data } = await apiClient.patch<{ data: BillingPlanTier }>(
    `platform/billing/catalog/tiers/${tierId}`,
    input,
  );
  return data.data;
}

export async function listBillingTierPriceHistory(tierId: string): Promise<BillingPlanPrice[]> {
  const { data } = await apiClient.get<{ data: BillingPlanPrice[] }>(
    `platform/billing/catalog/tiers/${tierId}/prices`,
  );
  return data.data;
}

export async function publishBillingCatalogPrice(
  tierId: string,
  input: PublishBillingCatalogPriceInput,
): Promise<BillingPlanPrice> {
  const { data } = await apiClient.post<{ data: BillingPlanPrice }>(
    `platform/billing/catalog/tiers/${tierId}/prices`,
    input,
  );
  return data.data;
}