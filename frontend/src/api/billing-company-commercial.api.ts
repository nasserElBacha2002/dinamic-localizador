import { apiClient } from "./client";
import type {
  CompanyCommercialBenefitsView,
  CompanyCommercialContractView,
  CreateNegotiatedAgreementInput,
  ModifyContractualTermsInput,
  RegisterCommercialBenefitInput,
  BillingSubscriptionTermResult,
  BillingSubscriptionWithTerms,
} from "../types/billing-company-commercial";

export async function getCompanyCommercialContracts(
  companyId: string,
  at?: string,
): Promise<CompanyCommercialContractView> {
  const { data } = await apiClient.get<{ data: CompanyCommercialContractView }>(
    `platform/billing/companies/${companyId}/contracts`,
    { params: at ? { at } : undefined },
  );
  return data.data;
}

export async function listCompanyCommercialBenefits(
  companyId: string,
  at?: string,
): Promise<CompanyCommercialBenefitsView> {
  const { data } = await apiClient.get<{ data: CompanyCommercialBenefitsView }>(
    `platform/billing/companies/${companyId}/commercial-benefits`,
    { params: at ? { at } : undefined },
  );
  return data.data;
}

export async function createNegotiatedAgreement(
  companyId: string,
  input: CreateNegotiatedAgreementInput,
): Promise<BillingSubscriptionWithTerms> {
  const { data } = await apiClient.post<{ data: BillingSubscriptionWithTerms }>(
    `platform/billing/companies/${companyId}/negotiated-agreements`,
    input,
  );
  return data.data;
}

export async function modifyContractualTerms(
  companyId: string,
  subscriptionId: string,
  input: ModifyContractualTermsInput,
): Promise<BillingSubscriptionTermResult> {
  const { data } = await apiClient.post<{ data: BillingSubscriptionTermResult }>(
    `platform/billing/companies/${companyId}/subscriptions/${subscriptionId}/contractual-terms`,
    input,
  );
  return data.data;
}

export async function registerCommercialBenefit(
  companyId: string,
  subscriptionId: string,
  input: RegisterCommercialBenefitInput,
): Promise<BillingSubscriptionTermResult> {
  const { data } = await apiClient.post<{ data: BillingSubscriptionTermResult }>(
    `platform/billing/companies/${companyId}/subscriptions/${subscriptionId}/commercial-benefits`,
    input,
  );
  return data.data;
}