import type { StatisticsFilters, StatisticsTableQuery } from "../schemas/statistics.schema";
import { MAX_STATISTICS_EXPORT_ROWS } from "../schemas/statistics.schema";
import { statisticsRepository } from "../repositories/statistics.repository";
import { operationalIncidentStatisticsRepository } from "../repositories/operations/operational-incident-statistics.repository";
import { companyOperationalSettingsService } from "./companies/company-operational-settings.service";
import type {
  AttendanceStatisticsPeriodComparison,
  AttendanceStatisticsSummary,
  AttendanceStatisticsSummaryPayload,
  OperationalIncidentSummaryMetrics,
} from "../types/statistics";
import {
  buildNormalizedIncidentRate,
  buildRateDelta,
} from "../utils/attendance/attendance-statistics-metrics";
import { buildActionExceptions } from "../utils/statistics/statistics-action-exceptions";
import { buildPaginationMeta } from "../utils/pagination";
import { resolveOperationTimezone } from "../utils/operations/operation-timezone";
import {
  buildStatisticsTimeContext,
  withPreviousPeriodFilters,
} from "../utils/statistics/statistics-period";
import {
  GENERAL_RANKING_CHART_LIMIT,
  buildAttentionEmployeesRankingFilters,
  buildIncidentServicesRankingFilters,
  buildLateEmployeesRankingFilters,
  buildLowCoverageOperationsRankingFilters,
} from "../utils/statistics/statistics-ranking-filters";

const resolvePagination = (query: StatisticsTableQuery) => {
  if (query.export) {
    return { page: 1, limit: MAX_STATISTICS_EXPORT_ROWS };
  }
  return { page: query.page, limit: query.limit };
};

const resolveTimeContext = async (companyId: string) => {
  const settings = await companyOperationalSettingsService.getCompanyOperationalSettings(companyId);
  const companyTimeZone = resolveOperationTimezone(settings?.operationTimezone);
  return buildStatisticsTimeContext(companyTimeZone);
};

const buildComparison = (
  current: AttendanceStatisticsSummary,
  previous: AttendanceStatisticsSummary,
  minSample: number,
): AttendanceStatisticsPeriodComparison => {
  const currentResolved = current.presentWorkdays + current.absentWorkdays;
  const previousResolved = previous.presentWorkdays + previous.absentWorkdays;
  const currentPunctuality = current.onTimeWorkdays + current.lateWorkdays;
  const previousPunctuality = previous.onTimeWorkdays + previous.lateWorkdays;
  const currentStarted = current.presentWorkdays;
  const previousStarted = previous.presentWorkdays;
  const currentLocation = current.locationEvaluableWorkdays || current.presentWorkdays;
  const previousLocation = previous.locationEvaluableWorkdays || previous.presentWorkdays;

  return {
    attendanceRate: buildRateDelta(
      current.attendanceRate,
      previous.attendanceRate,
      currentResolved,
      previousResolved,
      minSample,
    ),
    punctualityRate: buildRateDelta(
      current.punctualityRate,
      previous.punctualityRate,
      currentPunctuality,
      previousPunctuality,
      minSample,
    ),
    absenceRate: buildRateDelta(
      current.absenceRate,
      previous.absenceRate,
      currentResolved,
      previousResolved,
      minSample,
    ),
    openAttendanceRate: buildRateDelta(
      buildNormalizedIncidentRate(current.openAttendanceWorkdays, currentStarted),
      buildNormalizedIncidentRate(previous.openAttendanceWorkdays, previousStarted),
      currentStarted,
      previousStarted,
      minSample,
    ),
    outsideGeofenceRate: buildRateDelta(
      buildNormalizedIncidentRate(current.outsideGeofenceCount, currentLocation),
      buildNormalizedIncidentRate(previous.outsideGeofenceCount, previousLocation),
      currentLocation,
      previousLocation,
      minSample,
    ),
  };
};

const withExportMeta = (page: number, limit: number, total: number, isExport: boolean | undefined) => ({
  ...buildPaginationMeta(page, limit, total),
  truncated: Boolean(isExport && total > MAX_STATISTICS_EXPORT_ROWS),
  exportLimit: isExport ? MAX_STATISTICS_EXPORT_ROWS : undefined,
});

type SummaryLoadResult = {
  current: AttendanceStatisticsSummary;
  previousPeriod: AttendanceStatisticsSummary | null;
  companyTimeZone: string;
  companyLocalDate: string;
  minSampleWorkdays: number;
};

/** Maps a settled incident metrics promise into summary fields (testable without DB). */
export const resolveIncidentMetricsSettlement = (
  result: PromiseSettledResult<OperationalIncidentSummaryMetrics>,
  companyId: string,
): {
  operationalIncidents: OperationalIncidentSummaryMetrics | null;
  operationalIncidentsStatus: "AVAILABLE" | "UNAVAILABLE";
} => {
  if (result.status === "fulfilled") {
    return {
      operationalIncidents: result.value,
      operationalIncidentsStatus: "AVAILABLE",
    };
  }
  console.error("[statistics] operational incident summary failed", {
    companyId,
    message: result.reason instanceof Error ? result.reason.message : String(result.reason),
  });
  return {
    operationalIncidents: null,
    operationalIncidentsStatus: "UNAVAILABLE",
  };
};

/**
 * Shared loader for summary + incident metrics (used by getSummary and getActionExceptions).
 * Does not re-fetch when building action exceptions from an already-loaded payload.
 */
const loadSummaryPayload = async (
  companyId: string,
  filters: StatisticsFilters,
): Promise<SummaryLoadResult> => {
  const time = await resolveTimeContext(companyId);
  const currentPromise = statisticsRepository.getSummary(
    companyId,
    filters,
    time.referenceAtUtc,
  );
  const incidentsPromise = operationalIncidentStatisticsRepository.getSummaryMetrics(
    companyId,
    filters,
    time.referenceAtUtc,
    time.companyTimeZone,
  );
  const previousFilters = withPreviousPeriodFilters(filters, time.companyTimeZone);
  const previousPromise = previousFilters
    ? statisticsRepository.getSummary(companyId, previousFilters, time.referenceAtUtc)
    : Promise.resolve(null);

  const [currentBaseResult, previousResult, incidentsResult] = await Promise.allSettled([
    currentPromise,
    previousPromise,
    incidentsPromise,
  ]);

  if (currentBaseResult.status === "rejected") {
    throw currentBaseResult.reason;
  }

  const { operationalIncidents, operationalIncidentsStatus } = resolveIncidentMetricsSettlement(
    incidentsResult,
    companyId,
  );

  const previousPeriod =
    previousResult.status === "fulfilled" ? previousResult.value : null;

  const current: AttendanceStatisticsSummary = {
    ...currentBaseResult.value,
    operationalIncidents,
    operationalIncidentsStatus,
  };

  return {
    current,
    previousPeriod,
    companyTimeZone: time.companyTimeZone,
    companyLocalDate: time.companyLocalDate,
    minSampleWorkdays: time.minSampleWorkdays,
  };
};

export const statisticsService = {
  async getSummary(companyId: string, filters: StatisticsFilters) {
    const loaded = await loadSummaryPayload(companyId, filters);
    const comparison =
      loaded.previousPeriod != null
        ? buildComparison(loaded.current, loaded.previousPeriod, loaded.minSampleWorkdays)
        : null;

    const data: AttendanceStatisticsSummaryPayload = {
      ...loaded.current,
      previousPeriod: loaded.previousPeriod,
      comparison,
      minSampleWorkdays: loaded.minSampleWorkdays,
      companyTimeZone: loaded.companyTimeZone,
      companyLocalDate: loaded.companyLocalDate,
      actionExceptions: buildActionExceptions(loaded.current),
      operationalIncidentsNonExclusive: true,
    };

    return { data };
  },

  async getGeneralRankings(companyId: string, filters: StatisticsFilters) {
    const time = await resolveTimeContext(companyId);
    const limit = GENERAL_RANKING_CHART_LIMIT;
    const attention = statisticsRepository.getByEmployee(
      companyId,
      buildAttentionEmployeesRankingFilters(filters),
      1,
      limit,
      "incidentCount",
      "desc",
      time.referenceAtUtc,
    );
    const late = statisticsRepository.getByEmployee(
      companyId,
      buildLateEmployeesRankingFilters(filters),
      1,
      limit,
      "lateWorkdays",
      "desc",
      time.referenceAtUtc,
    );
    const coverage = statisticsRepository.getByOperation(
      companyId,
      buildLowCoverageOperationsRankingFilters(filters),
      1,
      limit,
      "coverageRate",
      "asc",
      time.referenceAtUtc,
    );
    const incidents = statisticsRepository.getByService(
      companyId,
      buildIncidentServicesRankingFilters(filters),
      1,
      limit,
      "incidentCount",
      "desc",
      time.referenceAtUtc,
    );
    const results = await Promise.allSettled([attention, late, coverage, incidents] as const);
    // A single chart failure must not discard the remaining successful charts.
    const toPage = <T>(result: PromiseSettledResult<{ data: T[]; total: number }>) =>
      result.status === "fulfilled"
        ? { data: result.value.data, meta: withExportMeta(1, limit, result.value.total, false) }
        : null;
    return { data: {
      attentionEmployees: toPage(results[0]),
      lateEmployees: toPage(results[1]),
      lowCoverageOperations: toPage(results[2]),
      incidentServices: toPage(results[3]),
    } };
  },

  async getIncidentDetails(companyId: string, query: StatisticsTableQuery) {
    const time = await resolveTimeContext(companyId);
    const { page, limit } = resolvePagination(query);
    const { data, total } = await operationalIncidentStatisticsRepository.getIncidentDetails(
      companyId,
      { ...query, page, limit },
      time.referenceAtUtc,
      time.companyTimeZone,
    );
    return { data, meta: withExportMeta(page, limit, total, query.export) };
  },

  async getTimeline(companyId: string, filters: StatisticsFilters) {
    const time = await resolveTimeContext(companyId);
    const data = await statisticsRepository.getTimeline(
      companyId,
      filters,
      time.referenceAtUtc,
      time.companyLocalDate,
    );
    return { data };
  },

  async getStatusDistribution(companyId: string, filters: StatisticsFilters) {
    const time = await resolveTimeContext(companyId);
    const data = await statisticsRepository.getStatusDistribution(
      companyId,
      filters,
      time.referenceAtUtc,
    );
    return { data };
  },

  async getActionExceptions(companyId: string, filters: StatisticsFilters) {
    const loaded = await loadSummaryPayload(companyId, filters);
    return { data: buildActionExceptions(loaded.current) };
  },

  async getByEmployee(companyId: string, query: StatisticsTableQuery) {
    const time = await resolveTimeContext(companyId);
    const { page, limit } = resolvePagination(query);
    const { data, total } = await statisticsRepository.getByEmployee(
      companyId,
      query,
      page,
      limit,
      query.sortBy,
      query.sortDirection,
      time.referenceAtUtc,
    );
    return { data, meta: withExportMeta(page, limit, total, query.export) };
  },

  async getByOperation(companyId: string, query: StatisticsTableQuery) {
    const time = await resolveTimeContext(companyId);
    const { page, limit } = resolvePagination(query);
    const { data, total } = await statisticsRepository.getByOperation(
      companyId,
      query,
      page,
      limit,
      query.sortBy,
      query.sortDirection,
      time.referenceAtUtc,
    );
    return { data, meta: withExportMeta(page, limit, total, query.export) };
  },

  async getByService(companyId: string, query: StatisticsTableQuery) {
    const time = await resolveTimeContext(companyId);
    const { page, limit } = resolvePagination(query);
    const { data, total } = await statisticsRepository.getByService(
      companyId,
      query,
      page,
      limit,
      query.sortBy,
      query.sortDirection,
      time.referenceAtUtc,
    );
    return { data, meta: withExportMeta(page, limit, total, query.export) };
  },

  async getWorkdayDetails(companyId: string, query: StatisticsTableQuery) {
    const time = await resolveTimeContext(companyId);
    const { page, limit } = resolvePagination(query);
    const { data, total } = await statisticsRepository.getWorkdayDetails(
      companyId,
      query,
      page,
      limit,
      time.referenceAtUtc,
    );
    return { data, meta: withExportMeta(page, limit, total, query.export) };
  },
};

/** Exported for unit tests. */
export const __test__ = { loadSummaryPayload, buildComparison };
