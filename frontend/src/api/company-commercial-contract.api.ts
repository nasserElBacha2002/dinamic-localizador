import { apiClient } from "./client";

export async function requestCompanyCommercialContract(
  companyId: string,
  message?: string,
): Promise<{ message: string; delivered: boolean }> {
  const { data } = await apiClient.post<{ data: { message: string; delivered: boolean } }>(
    `companies/${companyId}/commercial-contract-requests`,
    { message },
  );
  return data.data;
}
