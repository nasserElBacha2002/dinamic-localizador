import { apiClient } from "./client";
import type { CompanyCommercialWorkspace } from "../types/billing-company-commercial";

/** Workspace comercial de la empresa activa (endpoint en despliegue progresivo). */
export async function getCompanyCommercialWorkspace(companyId: string): Promise<CompanyCommercialWorkspace> {
  const { data } = await apiClient.get<{ data: CompanyCommercialWorkspace }>(
    `companies/${companyId}/commercial-workspace`,
  );
  return data.data;
}