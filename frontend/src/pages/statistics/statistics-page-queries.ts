import type { StatisticsFilters } from "../../types/statistics";

export {
  CHART_TOP_LIMIT,
  buildAttentionEmployeesFilters,
  buildTopLateEmployeesFilters,
  buildLowCoverageOperationsFilters,
  buildIncidentServicesFilters,
} from "../../utils/statistics-ranking-filters";

export const buildEmployeeTableExportFilters = (
  baseFilters: StatisticsFilters,
  sortBy: string,
  sortDirection: "asc" | "desc",
): StatisticsFilters => ({
  ...baseFilters,
  export: true,
  sortBy,
  sortDirection,
});

export const buildOperationTableExportFilters = (
  baseFilters: StatisticsFilters,
  sortBy: string,
  sortDirection: "asc" | "desc",
): StatisticsFilters => ({
  ...baseFilters,
  export: true,
  sortBy,
  sortDirection,
});

export const buildServiceTableExportFilters = (
  baseFilters: StatisticsFilters,
  sortBy: string,
  sortDirection: "asc" | "desc",
): StatisticsFilters => ({
  ...baseFilters,
  export: true,
  sortBy,
  sortDirection,
});

export const buildWorkdayDetailExportFilters = (
  baseFilters: StatisticsFilters,
): StatisticsFilters => ({
  ...baseFilters,
  export: true,
});