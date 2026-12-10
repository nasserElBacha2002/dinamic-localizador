export interface EmployeeCategory {
  id: string;
  companyId: string | null;
  name: string;
  normalizedName: string;
  isSystem: boolean;
  isActive: boolean;
  assignedEmployeesCount?: number;
  createdAt: string;
  updatedAt: string;
}

/** GET /employee-categories list rows (audit fields omitted on the wire). */
export type EmployeeCategoryListItem = Pick<
  EmployeeCategory,
  "id" | "companyId" | "name" | "normalizedName" | "isSystem" | "isActive"
> &
  Partial<Pick<EmployeeCategory, "assignedEmployeesCount">>;

export interface EmployeeCategorySummary {
  id: string;
  name: string;
  normalizedName?: string;
  isSystem: boolean;
  isActive: boolean;
}

export interface CreateEmployeeCategoryInput {
  name: string;
}

export interface UpdateEmployeeCategoryInput {
  name?: string;
  isActive?: boolean;
}

export interface ListEmployeeCategoriesFilters {
  includeInactive?: boolean;
}
