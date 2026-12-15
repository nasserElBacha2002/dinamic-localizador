import { apiClient } from "./client";
import type {
  BillingFinancialBankInstructionsList,
  BillingFinancialClientCompanySummary,
  BillingFinancialClientObligationDetail,
  BillingFinancialClientObligationListResult,
} from "../types/billing-financial-client";
import type { BillingFinancialObligationStatus } from "../types/billing-financial-admin";

export async function getCompanyFinancialPortalSummary(
  companyId: string,
): Promise<BillingFinancialClientCompanySummary> {
  const { data } = await apiClient.get<{ data: BillingFinancialClientCompanySummary }>(
    `companies/${companyId}/financial-portal/summary`,
  );
  return data.data;
}

export async function listCompanyFinancialPortalObligations(
  companyId: string,
  query?: {
    currency?: string;
    status?: BillingFinancialObligationStatus;
    dueAtFrom?: string;
    dueAtTo?: string;
    limit?: number;
    offset?: number;
  },
): Promise<BillingFinancialClientObligationListResult> {
  const { data } = await apiClient.get<{ data: BillingFinancialClientObligationListResult }>(
    `companies/${companyId}/financial-portal/obligations`,
    { params: query },
  );
  return data.data;
}

export async function getCompanyFinancialPortalObligationDetail(
  companyId: string,
  obligationId: string,
): Promise<BillingFinancialClientObligationDetail> {
  const { data } = await apiClient.get<{ data: BillingFinancialClientObligationDetail }>(
    `companies/${companyId}/financial-portal/obligations/${obligationId}`,
  );
  return data.data;
}

export async function getCompanyFinancialPortalBankInstructions(
  companyId: string,
): Promise<BillingFinancialBankInstructionsList> {
  const { data } = await apiClient.get<{ data: BillingFinancialBankInstructionsList }>(
    `companies/${companyId}/financial-portal/bank-instructions`,
  );
  return data.data;
}