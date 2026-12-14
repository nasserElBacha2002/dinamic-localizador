import type { PaginatedResponse } from "../types/api";
import type { Client, ClientFilters, ClientListItem } from "../types/client";
import type { ClientLocationTypeFilters, CompanyLocationType, CreateCompanyLocationTypeInput, UpdateCompanyLocationTypeInput } from "../types/company-location-type";
import type { SingleResponse } from "../types/api";
import type { Employee } from "../types/employee";
import { buildParams } from "./client";
import { scopedApiClient, type ScopedAxiosRequestConfig } from "./scoped-client";

export type ClientRequestOptions = Pick<ScopedAxiosRequestConfig, "signal" | "scopeCompanyId">;

export async function getClients(
  filters: ClientFilters = {},
  options?: ClientRequestOptions,
): Promise<PaginatedResponse<ClientListItem>> {
  const { data } = await scopedApiClient.get<PaginatedResponse<ClientListItem>>("clients", {
    params: buildParams(filters as Record<string, string | number | boolean | undefined>),
    ...options,
  });
  return data;
}

export async function getClientById(id: string, options?: ClientRequestOptions): Promise<Client> {
  const { data } = await scopedApiClient.get<SingleResponse<Client>>(`clients/${id}`, options);
  return data.data;
}
export async function createClient(input: { name: string }, options?: ClientRequestOptions): Promise<Client> {
  const { data } = await scopedApiClient.post<SingleResponse<Client>>("clients", input, options);
  return data.data;
}
export async function updateClient(id: string, input: { name: string }, options?: ClientRequestOptions): Promise<Client> {
  const { data } = await scopedApiClient.patch<SingleResponse<Client>>(`clients/${id}`, input, options);
  return data.data;
}
export async function activateClient(id: string, options?: ClientRequestOptions): Promise<Client> {
  const { data } = await scopedApiClient.post<SingleResponse<Client>>(`clients/${id}/activate`, undefined, options);
  return data.data;
}
export async function deactivateClient(id: string, options?: ClientRequestOptions): Promise<Client> {
  const { data } = await scopedApiClient.post<SingleResponse<Client>>(`clients/${id}/deactivate`, undefined, options);
  return data.data;
}
export async function getClientLocationTypes(
  clientId: string,
  filters: ClientLocationTypeFilters = {},
  options?: ClientRequestOptions,
): Promise<PaginatedResponse<CompanyLocationType>> {
  const { data } = await scopedApiClient.get<PaginatedResponse<CompanyLocationType>>(
    `clients/${clientId}/location-types`,
    {
      params: buildParams(filters as Record<string, string | number | boolean | undefined>),
      ...options,
    },
  );
  return data;
}
export async function createClientLocationType(clientId: string, input: CreateCompanyLocationTypeInput, options?: ClientRequestOptions): Promise<CompanyLocationType> {
  const { data } = await scopedApiClient.post<SingleResponse<CompanyLocationType>>(`clients/${clientId}/location-types`, input, options);
  return data.data;
}
export async function updateClientLocationType(clientId: string, id: string, input: UpdateCompanyLocationTypeInput, options?: ClientRequestOptions): Promise<CompanyLocationType> {
  const { data } = await scopedApiClient.patch<SingleResponse<CompanyLocationType>>(`clients/${clientId}/location-types/${id}`, input, options);
  return data.data;
}
export async function disableClientLocationType(clientId: string, id: string, options?: ClientRequestOptions): Promise<CompanyLocationType> {
  const { data } = await scopedApiClient.delete<SingleResponse<CompanyLocationType>>(`clients/${clientId}/location-types/${id}`, options);
  return data.data;
}
export async function getClientEmployees(clientId: string, options?: ClientRequestOptions): Promise<Employee[]> {
  const { data } = await scopedApiClient.get<SingleResponse<Employee[]>>(`clients/${clientId}/employees`, options);
  return data.data;
}
export async function replaceClientEmployees(clientId: string, employeeIds: string[], options?: ClientRequestOptions): Promise<Employee[]> {
  const { data } = await scopedApiClient.put<SingleResponse<Employee[]>>(`clients/${clientId}/employees`, { employeeIds }, options);
  return data.data;
}
export async function removeClientEmployee(clientId: string, employeeId: string, options?: ClientRequestOptions): Promise<Employee[]> {
  const { data } = await scopedApiClient.delete<SingleResponse<Employee[]>>(`clients/${clientId}/employees/${employeeId}`, options);
  return data.data;
}

export async function getAllClients(
  filters: Omit<ClientFilters, "page" | "limit"> = {},
  options?: ClientRequestOptions,
) {
  const limit = 100;
  const firstPage = await getClients({ ...filters, page: 1, limit }, options);

  if (firstPage.meta.totalPages <= 1) {
    return firstPage;
  }

  const data = [...firstPage.data];
  for (let page = 2; page <= firstPage.meta.totalPages; page += 1) {
    const nextPage = await getClients({ ...filters, page, limit }, options);
    data.push(...nextPage.data);
  }

  return {
    data,
    meta: {
      ...firstPage.meta,
      page: 1,
      limit: firstPage.meta.total,
    },
  };
}
