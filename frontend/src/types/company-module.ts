export type CompanyModuleKey =
  | "attendance"
  | "operations"
  | "absences"
  | "payroll_receipts"
  | "reports"
  | "bot_simulator";

export interface CompanyModule {
  companyId: string;
  moduleKey: CompanyModuleKey;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Module toggle state shared by list lean rows and PATCH responses. */
export type CompanyModuleState = Pick<CompanyModule, "moduleKey" | "isEnabled">;

/** GET /modules list response (audit fields omitted on the wire). */
export type CompanyModuleListItem = CompanyModuleState &
  Pick<CompanyModule, "companyId">;

export interface UpdateCompanyModuleItem {
  moduleKey: CompanyModuleKey;
  isEnabled: boolean;
}

export interface UpdateCompanyModulesInput {
  modules: UpdateCompanyModuleItem[];
}
