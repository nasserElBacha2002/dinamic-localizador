import sql from "mssql";
import type { AssignmentConfirmationStatus } from "../../constants/assignment-confirmation";
import { getPool } from "../../database/connection";
import type { OperationalStatus } from "../../types/auth";
import type { AttendanceRecord, Employee, Operation, Service } from "../../types/domain";
import { buildConfirmationStatusSql } from "../../utils/workdays/employee-workday-statistics-projection";
import { getPagination } from "../../utils/pagination";
import { mapOperationAttendanceSummaryRow } from "../../utils/operations/operation-attendance-summary.mapper";
import { resolveAttendanceSummaryWorkday } from "../../utils/operations/operation-attendance-workday-resolver";
import { mapOperationRow, mapServiceRow } from "../../utils/row-mappers";

export interface OperationAttendanceSummaryRow {
  assignmentId: string;
  employee: Employee;
  attendance: AttendanceRecord | null;
  operationalStatus: OperationalStatus;
  confirmationStatus: AssignmentConfirmationStatus;
  confirmedAt: string | null;
  unavailableAt: string | null;
  expectationStatus: string | null;
  absenceRequestId: string | null;
  employeeWorkdayId: string | null;
}

export interface OperationAttendanceSummaryCounts {
  assigned: number;
  checkedIn: number;
  valid: number;
  pendingReview: number;
  rejected: number;
  withoutCheckIn: number;
  confirmedEmployees: number;
  pendingConfirmationEmployees: number;
  unavailableEmployees: number;
}

const ACTIVE_ASSIGNMENT_JOIN = `
  INNER JOIN operation_assignments oa
    ON oa.id = ew.operation_assignment_id
   AND oa.company_id = ew.company_id
   AND oa.cancelled_at IS NULL
   AND ow.work_date >= oa.valid_from
   AND (oa.valid_until IS NULL OR ow.work_date <= oa.valid_until)
  INNER JOIN scheduled_operations occurrence_operation
    ON occurrence_operation.id = ow.operation_id
   AND occurrence_operation.company_id = ow.company_id
`;

const ATTENDANCE_CONFIRMATION_STATUS_SQL = buildConfirmationStatusSql(
  "occurrence_operation.operation_kind",
);

const buildSearchPredicate = (hasSearch: boolean): string =>
  hasSearch
    ? `    AND (
      e.name LIKE @search
      OR e.phone_number LIKE @search
      OR e.document_number LIKE @search
    )`
    : "";

/** Global operational rows: active assignment required, no search filter. */
export const buildOperationalEmployeesBaseQuery = (hasSearch: boolean): string => `
  FROM employee_workdays ew
  INNER JOIN operation_workdays ow
    ON ow.id = ew.operation_workday_id
   AND ow.company_id = ew.company_id
  INNER JOIN employees e
    ON e.id = ew.employee_id
   AND e.company_id = @companyId
  ${ACTIVE_ASSIGNMENT_JOIN}
  LEFT JOIN attendance_records ar
    ON ar.employee_workday_id = ew.id
   AND ar.company_id = ew.company_id
   AND ar.is_simulation = 0
  WHERE ow.operation_id = @operationId
    AND ow.company_id = @companyId
    AND ow.id = @operationWorkdayId
    AND ew.expectation_status <> 'CANCELLED'
${buildSearchPredicate(hasSearch)}
`;

/** @deprecated Use buildOperationalEmployeesBaseQuery */
export const buildEmployeesBaseQuery = buildOperationalEmployeesBaseQuery;

export const operationAttendanceRepository = {
  async getAttendanceSummary(
    companyId: string,
    operationId: string,
    page = 1,
    limit = 10,
    search?: string,
    workDate?: string,
    workdayId?: string,
  ): Promise<{
    operation: Operation;
    service: Service;
    operationWorkdayId: string | null;
    workDate: string | null;
    summary: OperationAttendanceSummaryCounts;
    employees: OperationAttendanceSummaryRow[];
    total: number;
  } | null> {
    const pool = getPool();
    const { offset } = getPagination(page, limit);
    const normalizedSearch = search?.trim();
    const hasSearch = Boolean(normalizedSearch);
    const searchLike = hasSearch ? `%${normalizedSearch}%` : null;
    const globalBaseQuery = buildOperationalEmployeesBaseQuery(false);
    const filteredBaseQuery = buildOperationalEmployeesBaseQuery(hasSearch);

    const operationResult = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .query(`
        SELECT
          i.*,
          s.id AS service_ref_id,
          s.name AS service_name,
          s.address AS service_address,
          s.latitude AS service_latitude,
          s.longitude AS service_longitude,
          s.allowed_radius_meters AS service_allowed_radius_meters,
          s.google_place_id AS service_google_place_id,
          s.active AS service_active,
          s.created_at AS service_created_at,
          s.updated_at AS service_updated_at
        FROM scheduled_operations i
        INNER JOIN operational_locations s ON s.id = i.service_id AND s.company_id = i.company_id
        WHERE i.id = @operationId
          AND i.company_id = @companyId
      `);

    if (!operationResult.recordset[0]) {
      return null;
    }

    const operationRow = operationResult.recordset[0] as Record<string, unknown>;
    const operation = mapOperationRow(operationRow);
    const service = mapServiceRow({
      id: operationRow.service_ref_id,
      name: operationRow.service_name,
      address: operationRow.service_address,
      latitude: operationRow.service_latitude,
      longitude: operationRow.service_longitude,
      allowed_radius_meters: operationRow.service_allowed_radius_meters,
      google_place_id: operationRow.service_google_place_id,
      active: operationRow.service_active,
      created_at: operationRow.service_created_at,
      updated_at: operationRow.service_updated_at,
    });

    const resolvedWorkday = await resolveAttendanceSummaryWorkday(
      companyId,
      operationId,
      operation,
      { workDate, workdayId },
    );

    if (!resolvedWorkday) {
      return {
        operation,
        service,
        operationWorkdayId: null,
        workDate: workDate ?? null,
        summary: {
          assigned: 0,
          checkedIn: 0,
          valid: 0,
          pendingReview: 0,
          rejected: 0,
          withoutCheckIn: 0,
          confirmedEmployees: 0,
          pendingConfirmationEmployees: 0,
          unavailableEmployees: 0,
        },
        employees: [],
        total: 0,
      };
    }

    const { operationWorkdayId, workDate: resolvedWorkDate } = resolvedWorkday;

    const summaryResult = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT
          COUNT(*) AS assigned,
          SUM(CASE WHEN ar.id IS NOT NULL THEN 1 ELSE 0 END) AS checked_in,
          SUM(CASE WHEN ar.validation_status = 'VALID' THEN 1 ELSE 0 END) AS valid_count,
          SUM(CASE WHEN ar.validation_status = 'PENDING_REVIEW' THEN 1 ELSE 0 END) AS pending_review,
          SUM(CASE WHEN ar.validation_status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected,
          SUM(CASE WHEN ar.id IS NULL AND ew.expectation_status = 'EXPECTED' THEN 1 ELSE 0 END) AS without_check_in,
          SUM(CASE WHEN (${ATTENDANCE_CONFIRMATION_STATUS_SQL}) = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_employees,
          SUM(CASE WHEN (${ATTENDANCE_CONFIRMATION_STATUS_SQL}) = 'PENDING' THEN 1 ELSE 0 END) AS pending_confirmation_employees,
          SUM(CASE WHEN (${ATTENDANCE_CONFIRMATION_STATUS_SQL}) = 'UNAVAILABLE' THEN 1 ELSE 0 END) AS unavailable_employees
        ${globalBaseQuery}
      `);

    const summaryRow = summaryResult.recordset[0] as Record<string, unknown>;
    const summary: OperationAttendanceSummaryCounts = {
      assigned: Number(summaryRow.assigned ?? 0),
      checkedIn: Number(summaryRow.checked_in ?? 0),
      valid: Number(summaryRow.valid_count ?? 0),
      pendingReview: Number(summaryRow.pending_review ?? 0),
      rejected: Number(summaryRow.rejected ?? 0),
      withoutCheckIn: Number(summaryRow.without_check_in ?? 0),
      confirmedEmployees: Number(summaryRow.confirmed_employees ?? 0),
      pendingConfirmationEmployees: Number(summaryRow.pending_confirmation_employees ?? 0),
      unavailableEmployees: Number(summaryRow.unavailable_employees ?? 0),
    };

    const filteredCountResult = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("search", sql.NVarChar, searchLike)
      .query(`
        SELECT COUNT(*) AS filtered_total
        ${filteredBaseQuery}
      `);

    const filteredTotal = Number(
      (filteredCountResult.recordset[0] as { filtered_total?: number }).filtered_total ?? 0,
    );

    const employeesResult = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("offset", sql.Int, offset)
      .input("limit", sql.Int, limit)
      .input("search", sql.NVarChar, searchLike)
      .query(`
        SELECT
          e.*,
          ew.operation_assignment_id AS assignment_id,
          ew.expectation_status,
          ew.absence_request_id,
          (${ATTENDANCE_CONFIRMATION_STATUS_SQL}) AS confirmation_status,
          CASE
            WHEN ew.confirmed_at IS NOT NULL THEN ew.confirmed_at
            WHEN occurrence_operation.operation_kind = N'RECURRING' THEN NULL
            ELSE oa.confirmed_at
          END AS confirmed_at,
          COALESCE(ew.unavailable_at, oa.unavailable_at) AS unavailable_at,
          ew.id AS employee_workday_id,
          ar.id AS attendance_id,
          ar.operation_id AS attendance_operation_id,
          ar.employee_id AS attendance_employee_id,
          ar.received_latitude,
          ar.received_longitude,
          ar.distance_meters,
          ar.validation_status,
          ar.location_status,
          ar.punctuality_status,
          ar.source_message_sid,
          ar.validation_reason,
          ar.reviewed_by,
          ar.reviewed_at,
          ar.review_reason,
          ar.received_at,
          ar.checkout_at,
          ar.checkout_latitude,
          ar.checkout_longitude,
          ar.checkout_distance_meters,
          ar.checkout_status,
          ar.checkout_review_reason,
          ar.early_departure_minutes,
          ar.extra_worked_minutes,
          ar.checkout_message_sid,
          ar.arrival_source,
          ar.checkout_source,
          ar.employee_workday_id AS attendance_employee_workday_id,
          ar.created_at AS attendance_created_at
        ${filteredBaseQuery}
        ORDER BY e.name ASC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    const employees = employeesResult.recordset.map((row) =>
      mapOperationAttendanceSummaryRow(row as Record<string, unknown>),
    );

    return {
      operation,
      service,
      operationWorkdayId,
      workDate: resolvedWorkDate,
      summary,
      employees,
      total: filteredTotal,
    };
  },
};
