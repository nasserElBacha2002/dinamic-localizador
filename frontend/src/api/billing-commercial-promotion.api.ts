import { apiClient } from "./client";
import type {
  BillingCommercialPromotionAdhesionListResult,
  BillingCommercialPromotionAdhesionView,
  BillingCommercialPromotionDetails,
  BillingCommercialPromotionListResult,
  CompanyPromotionPortalContext,
  CreatePromotionAdhesionInput,
  CreatePromotionInput,
  RecordPromotionAcceptanceInput,
} from "../types/billing-commercial-promotion";

export async function listCommercialPromotions(params?: {
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<BillingCommercialPromotionListResult> {
  const { data } = await apiClient.get<{ data: BillingCommercialPromotionListResult }>(
    "platform/billing/catalog/promotions",
    { params },
  );
  return data.data;
}

export async function getCommercialPromotion(promotionId: string): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.get<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}`,
  );
  return data.data;
}

export async function createCommercialPromotion(
  input: CreatePromotionInput,
): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.post<{ data: BillingCommercialPromotionDetails }>(
    "platform/billing/catalog/promotions",
    input,
  );
  return data.data;
}

export async function updateCommercialPromotionDraft(
  promotionId: string,
  input: Omit<CreatePromotionInput, "promotionCode">,
): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.patch<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}`,
    input,
  );
  return data.data;
}

export async function setCommercialPromotionPublicWebsite(
  promotionId: string,
  enabled: boolean,
): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.patch<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}/public-website`,
    { enabled },
  );
  return data.data;
}

export async function publishCommercialPromotion(promotionId: string): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.post<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}/publish`,
  );
  return data.data;
}

export async function pauseCommercialPromotion(promotionId: string): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.post<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}/pause`,
  );
  return data.data;
}

export async function resumeCommercialPromotion(promotionId: string): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.post<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}/resume`,
  );
  return data.data;
}

export async function expireCommercialPromotion(promotionId: string): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.post<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}/expire`,
  );
  return data.data;
}

export async function archiveCommercialPromotion(promotionId: string): Promise<BillingCommercialPromotionDetails> {
  const { data } = await apiClient.post<{ data: BillingCommercialPromotionDetails }>(
    `platform/billing/catalog/promotions/${promotionId}/archive`,
  );
  return data.data;
}

export async function listCompanyPromotionAdhesions(
  companyId: string,
  params?: { limit?: number; offset?: number },
): Promise<BillingCommercialPromotionAdhesionListResult> {
  const { data } = await apiClient.get<{ data: BillingCommercialPromotionAdhesionListResult }>(
    `platform/billing/companies/${companyId}/promotion-adhesions`,
    { params },
  );
  return data.data;
}

export async function getCompanyPromotionAdhesion(
  companyId: string,
  adhesionId: string,
): Promise<BillingCommercialPromotionAdhesionView> {
  const { data } = await apiClient.get<{ data: BillingCommercialPromotionAdhesionView }>(
    `platform/billing/companies/${companyId}/promotion-adhesions/${adhesionId}`,
  );
  return data.data;
}

export async function createCompanyPromotionAdhesion(
  companyId: string,
  input: CreatePromotionAdhesionInput,
): Promise<{ record: BillingCommercialPromotionAdhesionView; idempotentReplay: boolean }> {
  const { data } = await apiClient.post<{
    data: { record: BillingCommercialPromotionAdhesionView; idempotentReplay: boolean };
  }>(`platform/billing/companies/${companyId}/promotion-adhesions`, input);
  return data.data;
}

export async function reconcileCompanyPromotionAdhesion(
  companyId: string,
  adhesionId: string,
  dryRun = true,
) {
  const { data } = await apiClient.post<{ data: unknown }>(
    `platform/billing/companies/${companyId}/promotion-adhesions/${adhesionId}/reconcile`,
    undefined,
    { params: { dryRun: dryRun ? "true" : "false" } },
  );
  return data.data;
}

export async function previewCompanyPromotionPenalty(companyId: string, adhesionId: string) {
  const { data } = await apiClient.get<{ data: unknown }>(
    `platform/billing/companies/${companyId}/promotion-adhesions/${adhesionId}/cancellation-penalty-preview`,
  );
  return data.data;
}

export async function listCompanyPromotionAdhesionEvents(companyId: string, adhesionId: string) {
  const { data } = await apiClient.get<{ data: unknown[] }>(
    `platform/billing/companies/${companyId}/promotion-adhesions/${adhesionId}/events`,
  );
  return data.data;
}

export async function getCompanyPromotionPortalContext(
  companyId: string,
): Promise<CompanyPromotionPortalContext> {
  const { data } = await apiClient.get<{ data: CompanyPromotionPortalContext }>(
    `companies/${companyId}/financial-portal/promotion-context`,
  );
  return data.data;
}

export type BillingFxQuoteListItem = {
  id: string;
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  source: string;
  effectiveAt: string;
  createdAt: string;
};

export async function listBillingFxQuotes(params?: {
  fromCurrency?: string;
  toCurrency?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: BillingFxQuoteListItem[]; total: number }> {
  const { data } = await apiClient.get<{
    data: { rows: BillingFxQuoteListItem[]; total: number };
  }>("platform/billing/fx-quotes", { params });
  return { items: data.data.rows, total: data.data.total };
}

export async function registerBillingFxQuote(input: {
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  source?: string;
  effectiveAt: string;
  adjustmentReason?: string | null;
}) {
  const { data } = await apiClient.post<{ data: BillingFxQuoteListItem }>(
    "platform/billing/fx-quotes",
    input,
  );
  return data.data;
}

export async function requestCompanyPromotionCancellation(
  companyId: string,
  adhesionId: string,
  input: { idempotencyKey: string; reason: string },
) {
  const { data } = await apiClient.post<{ data: unknown }>(
    `companies/${companyId}/promotion-adhesions/${adhesionId}/cancel`,
    input,
  );
  return data.data;
}

export async function previewClientPromotionCancellation(companyId: string, adhesionId: string) {
  const { data } = await apiClient.get<{ data: unknown }>(
    `companies/${companyId}/promotion-adhesions/${adhesionId}/cancellation-penalty-preview`,
  );
  return data.data;
}

export async function resolveCompanyPromotionCancellation(
  companyId: string,
  adhesionId: string,
  input: { idempotencyKey: string; reason: string },
) {
  const { data } = await apiClient.post<{ data: unknown }>(
    `platform/billing/companies/${companyId}/promotion-adhesions/${adhesionId}/cancel`,
    input,
  );
  return data.data;
}

export async function recordCompanyPromotionAcceptance(
  companyId: string,
  adhesionId: string,
  input: RecordPromotionAcceptanceInput,
) {
  const { data } = await apiClient.post<{ data: unknown }>(
    `companies/${companyId}/promotion-adhesions/${adhesionId}/acceptance`,
    input,
  );
  return data.data;
}