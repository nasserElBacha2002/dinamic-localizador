import type { StatisticsFilters, StatisticsRankingMode } from "../../schemas/statistics.schema";

export const GENERAL_RANKING_CHART_LIMIT = 10;

const withRankingMode = (filters: StatisticsFilters, rankingMode: StatisticsRankingMode): StatisticsFilters => ({
  ...filters,
  rankingMode,
});

export const buildAttentionEmployeesRankingFilters = (filters: StatisticsFilters): StatisticsFilters =>
  withRankingMode(filters, "attention_employees");

export const buildLateEmployeesRankingFilters = (filters: StatisticsFilters): StatisticsFilters =>
  withRankingMode(filters, "late_employees");

export const buildLowCoverageOperationsRankingFilters = (filters: StatisticsFilters): StatisticsFilters =>
  withRankingMode(filters, "low_coverage_operations");

export const buildIncidentServicesRankingFilters = (filters: StatisticsFilters): StatisticsFilters =>
  withRankingMode(filters, "incident_services");