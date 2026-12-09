import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createEmployeeCategory,
  getEmployeeCategories,
  updateEmployeeCategory,
} from "../api/employee-categories.api";
import type {
  CreateEmployeeCategoryInput,
  EmployeeCategory,
  ListEmployeeCategoriesFilters,
  UpdateEmployeeCategoryInput,
} from "../types/employee-category";
import { employeeKeys } from "../queryKeys/employees";
import { employeeCategoryKeys } from "../queryKeys/employee-categories";
import { QUERY_STALE_TIMES } from "../lib/query-stale-times";
import { useOperationalQueryEnabled } from "./useOperationalQueryEnabled";

/**
 * DIN-595 (Q-21): una sola key por empresa para el catálogo de categorías. Se pide siempre con
 * `includeInactive=true` (mismo permiso en el backend) y las activas se filtran en el cliente.
 */
const EMPLOYEE_CATEGORIES_CATALOG_FILTERS: ListEmployeeCategoriesFilters = { includeInactive: true };

const selectActiveEmployeeCategories = (categories: EmployeeCategory[]): EmployeeCategory[] =>
  categories.filter((category) => category.isActive !== false);

/** @deprecated Prefer employeeCategoryKeys.list */
export const employeeCategoriesQueryKey = (
  companyId: string | undefined,
  filters: ListEmployeeCategoriesFilters,
) => employeeCategoryKeys.list(companyId, filters);

export function useEmployeeCategories(
  filters: ListEmployeeCategoriesFilters = {},
  extraEnabled = true,
) {
  const { companyId, enabled } = useOperationalQueryEnabled(extraEnabled);

  return useQuery({
    queryKey: employeeCategoryKeys.list(companyId, EMPLOYEE_CATEGORIES_CATALOG_FILTERS),
    queryFn: () => getEmployeeCategories(EMPLOYEE_CATEGORIES_CATALOG_FILTERS),
    select: filters.includeInactive ? undefined : selectActiveEmployeeCategories,
    enabled,
    staleTime: QUERY_STALE_TIMES.catalog,
  });
}

export function useCreateEmployeeCategory() {
  const queryClient = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();

  return useMutation({
    mutationFn: (input: CreateEmployeeCategoryInput) => createEmployeeCategory(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: employeeCategoryKeys.lists(companyId) });
    },
  });
}

export function useUpdateEmployeeCategory() {
  const queryClient = useQueryClient();
  const { companyId } = useOperationalQueryEnabled();

  return useMutation({
    mutationFn: ({
      categoryId,
      input,
    }: {
      categoryId: string;
      input: UpdateEmployeeCategoryInput;
    }) => updateEmployeeCategory(categoryId, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: employeeCategoryKeys.lists(companyId) }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.lists(companyId) }),
      ]);
    },
  });
}
