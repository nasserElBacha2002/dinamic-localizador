import { apiClient } from "./client";
import type {
  CreatePlatformCompanyInput,
  PlatformCompany,
  PlatformCompanyCreateResult,
  PlatformCompanyLifecycle,
} from "../types/platform-company";
import type { PlatformCompanyLookup } from "../types/platform-company-lookup";

export async function getPlatformCompanies(): Promise<PlatformCompany[]> {
  const { data } = await apiClient.get<{ data: PlatformCompany[] }>("platform/companies");
  return data.data;
}

export async function getPlatformCompanyLookups(
  query: { search?: string; limit?: number; id?: string },
  options?: { signal?: AbortSignal },
): Promise<PlatformCompanyLookup[]> {
  const params: Record<string, string> = {};
  if (query.search) {
    params.search = query.search.trim().slice(0, 200);
  }
  if (query.limit != null) {
    params.limit = String(query.limit);
  }
  if (query.id) {
    params.id = query.id;
  }
  const { data } = await apiClient.get<{ data: PlatformCompanyLookup[] }>("platform/companies/lookups", {
    params,
    signal: options?.signal,
  });
  return data.data;
}

export async function createPlatformCompany(input: CreatePlatformCompanyInput) {
  const { data } = await apiClient.post<PlatformCompanyCreateResult>("platform/companies", input);
  return data;
}

export async function deactivatePlatformCompany(companyId: string, reason: string) {
  const { data } = await apiClient.post<{ data: PlatformCompanyLifecycle }>(
    `platform/companies/${companyId}/deactivate`,
    { reason },
  );
  return data.data;
}

export async function reactivatePlatformCompany(companyId: string) {
  const { data } = await apiClient.post<{ data: PlatformCompanyLifecycle }>(
    `platform/companies/${companyId}/reactivate`,
  );
  return data.data;
}

export async function getPlatformCompanyDeletionStatus(companyId: string) {
  const { data } = await apiClient.get<{ data: PlatformCompanyLifecycle }>(
    `platform/companies/${companyId}/deletion-status`,
  );
  return data.data;
}
