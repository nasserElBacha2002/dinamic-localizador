import type { CompanyModuleDto } from "../../types/company";
import type { Client } from "../../types/domain";
import type { EmployeeCategory } from "../../types/employee-category";
import type { CompanyLocationZoneView } from "../../types/location-zone";
import { omitAudit } from "./omit-audit";

export type LocationZoneOptionItem = {
  id: string;
  name: string;
  locality: string | null;
  isActive: boolean;
};

export const toLocationZoneOptionItem = (zone: CompanyLocationZoneView): LocationZoneOptionItem => ({
  id: zone.id,
  name: zone.name,
  locality: zone.locality,
  isActive: zone.isActive !== false && zone.associationActive !== false,
});

export type CompanyModuleListItem = Pick<CompanyModuleDto, "companyId" | "moduleKey" | "isEnabled">;

export const toCompanyModuleListItem = (module: CompanyModuleDto): CompanyModuleListItem =>
  omitAudit(module);

export type ClientListItem = Pick<Client, "id" | "companyId" | "name" | "isActive">;

export const toClientListItem = (client: Client): ClientListItem => ({
  id: client.id,
  companyId: client.companyId,
  name: client.name,
  isActive: client.isActive,
});

export type EmployeeCategoryListItem = Pick<
  EmployeeCategory,
  "id" | "companyId" | "name" | "normalizedName" | "isSystem" | "isActive"
> &
  Partial<Pick<EmployeeCategory, "assignedEmployeesCount">>;

export const toEmployeeCategoryListItem = (category: EmployeeCategory): EmployeeCategoryListItem => {
  const lean: EmployeeCategoryListItem = {
    id: category.id,
    companyId: category.companyId,
    name: category.name,
    normalizedName: category.normalizedName,
    isSystem: category.isSystem,
    isActive: category.isActive,
  };
  if (category.assignedEmployeesCount !== undefined) {
    lean.assignedEmployeesCount = category.assignedEmployeesCount;
  }
  return lean;
};