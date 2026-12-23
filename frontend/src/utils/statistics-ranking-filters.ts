import type { StatisticsFilters } from "../types/statistics";

export const CHART_TOP_LIMIT = 10;

export const buildAttentionEmployeesFilters = (
  baseFilters: StatisticsFilters,
): StatisticsFilters => ({
  ...baseFilters,
  page: 1,
  limit: CHART_TOP_LIMIT,
  sortBy: "incidentCount",
  sortDirection: "desc",
  rankingMode: "attention_employees",
});

export const buildTopLateEmployeesFilters = (
  baseFilters: StatisticsFilters,
): StatisticsFilters => ({
  ...baseFilters,
  page: 1,
  limit: CHART_TOP_LIMIT,
  sortBy: "lateWorkdays",
  sortDirection: "desc",
  rankingMode: "late_employees",
});

export const buildLowCoverageOperationsFilters = (
  baseFilters: StatisticsFilters,
): StatisticsFilters => ({
  ...baseFilters,
  page: 1,
  limit: CHART_TOP_LIMIT,
  sortBy: "coverageRate",
  sortDirection: "asc",
  rankingMode: "low_coverage_operations",
});

export const buildIncidentServicesFilters = (
  baseFilters: StatisticsFilters,
): StatisticsFilters => ({
  ...baseFilters,
  page: 1,
  limit: CHART_TOP_LIMIT,
  sortBy: "incidentCount",
  sortDirection: "desc",
  rankingMode: "incident_services",
});