import { apiClient } from "./client";
import type {
  BillingFinancialCompanySummary,
  BillingFinancialObligationDetail,
  BillingFinancialObligationListResult,
  ListFinancialObligationsQuery,
  RegisterFinancialPaymentInput,
  RegisterFinancialPaymentResult,
  RegisterFinancialReversalInput,
  RegisterFinancialReversalResult,
  CompanyFinancialSuspensionHistory,
} from "../types/billing-financial-admin";

export async function listFinancialObligations(
  query: ListFinancialObligationsQuery,
): Promise<BillingFinancialObligationListResult> {
  const { data } = await apiClient.get<{ data: BillingFinancialObligationListResult }>(
    "platform/billing/financial-obligations",
    { params: query },
  );
  return data.data;
}

export async function listCompanyFinancialObligations(
  companyId: string,
  query: Omit<ListFinancialObligationsQuery, "companyId">,
): Promise<BillingFinancialObligationListResult> {
  const { data } = await apiClient.get<{ data: BillingFinancialObligationListResult }>(
    `platform/billing/companies/${companyId}/financial-obligations`,
    { params: query },
  );
  return data.data;
}

export async function getCompanyFinancialSummary(
  companyId: string,
): Promise<BillingFinancialCompanySummary> {
  const { data } = await apiClient.get<{ data: BillingFinancialCompanySummary }>(
    `platform/billing/companies/${companyId}/financial-summary`,
  );
  return data.data;
}

export async function getFinancialObligationDetail(
  companyId: string,
  obligationId: string,
): Promise<BillingFinancialObligationDetail> {
  const { data } = await apiClient.get<{ data: BillingFinancialObligationDetail }>(
    `platform/billing/companies/${companyId}/financial-obligations/${obligationId}`,
  );
  return data.data;
}

export async function registerFinancialPayment(
  companyId: string,
  obligationId: string,
  input: RegisterFinancialPaymentInput,
): Promise<RegisterFinancialPaymentResult> {
  const { data } = await apiClient.post<{ data: RegisterFinancialPaymentResult }>(
    `platform/billing/companies/${companyId}/financial-obligations/${obligationId}/payments`,
    input,
  );
  return data.data;
}

export async function registerFinancialReversal(
  companyId: string,
  obligationId: string,
  paymentMovementId: string,
  input: RegisterFinancialReversalInput,
): Promise<RegisterFinancialReversalResult> {
  const { data } = await apiClient.post<{ data: RegisterFinancialReversalResult }>(
    `platform/billing/companies/${companyId}/financial-obligations/${obligationId}/payments/${paymentMovementId}/reversals`,
    input,
  );
  return data.data;
}

export async function getCompanyFinancialSuspensions(
  companyId: string,
): Promise<CompanyFinancialSuspensionHistory> {
  const { data } = await apiClient.get<{ data: CompanyFinancialSuspensionHistory }>(
    `platform/billing/companies/${companyId}/financial-suspensions`,
  );
  return data.data;
}