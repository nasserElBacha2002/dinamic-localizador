import type {
  CompanyModule,
  CompanyModuleListItem,
  UpdateCompanyModulesInput,
} from "../types/company-module";
import { scopedApiClient } from "./scoped-client";

export async function getCompanyModules(): Promise<CompanyModuleListItem[]> {
  const { data } = await scopedApiClient.get<{ data: CompanyModuleListItem[] }>("modules");
  return data.data;
}

export async function updateCompanyModules(
  input: UpdateCompanyModulesInput,
): Promise<CompanyModule[]> {
  const { data } = await scopedApiClient.patch<{ data: CompanyModule[] }>("modules", input);
  return data.data;
}
