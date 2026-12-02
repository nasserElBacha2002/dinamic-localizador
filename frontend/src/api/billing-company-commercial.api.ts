import { apiClient } from "./client";
import type {
  CompanyBillingPolicy,
  CompanyCommercialBenefitsView,
  CompanyCommercialContractView,
  CommercialOnboardingInput,
  CommercialOnboardingResult,
  ConvertTrialInput,
  ExtendTemporaryExemptionInput,
  ExtendTrialInput,
  GrantPermanentExemptionInput,
  GrantTemporaryExemptionInput,
  CreateNegotiatedAgreementInput,
  ModifyContractualTermsInput,
  RegisterCommercialBenefitInput,
  RevokePermanentExemptionInput,
  RevokeTemporaryExemptionInput,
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

export async function getCompanyCommercialPolicy(companyId: string): Promise<CompanyBillingPolicy> {
  const { data } = await apiClient.get<{ data: CompanyBillingPolicy }>(
    `platform/billing/companies/${companyId}/commercial-policy`,
  );
  return data.data;
}

export async function createCompanyCommercialOnboarding(
  input: CommercialOnboardingInput,
): Promise<CommercialOnboardingResult> {
  const { data } = await apiClient.post<{ data: CommercialOnboardingResult }>(
    "platform/billing/companies/commercial-onboarding",
    input,
  );
  return data.data;
}

export async function extendCompanyTrial(
  companyId: string,
  input: ExtendTrialInput,
): Promise<BillingSubscriptionTermResult> {
  const { data } = await apiClient.post<{ data: BillingSubscriptionTermResult }>(
    `platform/billing/companies/${companyId}/extend-trial`,
    input,
  );
  return data.data;
}

export async function convertCompanyTrial(
  companyId: string,
  input: ConvertTrialInput,
): Promise<CompanyBillingPolicy> {
  const { data } = await apiClient.post<{ data: CompanyBillingPolicy }>(
    `platform/billing/companies/${companyId}/convert-trial`,
    input,
  );
  return data.data;
}

export async function grantPermanentExemption(
  companyId: string,
  input: GrantPermanentExemptionInput,
): Promise<CompanyBillingPolicy> {
  const { data } = await apiClient.post<{ data: CompanyBillingPolicy }>(
    `platform/billing/companies/${companyId}/exemptions/permanent`,
    input,
  );
  return data.data;
}

export async function grantTemporaryExemption(
  companyId: string,
  input: GrantTemporaryExemptionInput,
): Promise<CompanyBillingPolicy> {
  const { data } = await apiClient.post<{ data: CompanyBillingPolicy }>(
    `platform/billing/companies/${companyId}/exemptions/temporary`,
    input,
  );
  return data.data;
}

export async function extendTemporaryExemption(
  companyId: string,
  input: ExtendTemporaryExemptionInput,
): Promise<CompanyBillingPolicy> {
  const { data } = await apiClient.post<{ data: CompanyBillingPolicy }>(
    `platform/billing/companies/${companyId}/exemptions/temporary/extend`,
    input,
  );
  return data.data;
}

export async function revokeTemporaryExemption(
  companyId: string,
  input: RevokeTemporaryExemptionInput = {},
): Promise<CompanyBillingPolicy> {
  const { data } = await apiClient.post<{ data: CompanyBillingPolicy }>(
    `platform/billing/companies/${companyId}/exemptions/temporary/revoke`,
    input,
  );
  return data.data;
}

export async function revokePermanentExemption(
  companyId: string,
  input: RevokePermanentExemptionInput,
): Promise<CompanyBillingPolicy> {
  const { data } = await apiClient.post<{ data: CompanyBillingPolicy }>(
    `platform/billing/companies/${companyId}/exemptions/permanent/revoke`,
    input,
  );
  return data.data;
}