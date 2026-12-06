import sql from "mssql";
import { getPool } from "../../database/connection";
import type { EmployeeWorkdayCancellationReason } from "../../constants/workday-cancellation-reason";
import type { EmployeeWorkday, EmployeeWorkdayScheduleContext } from "../../types/workday";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";
import { toDateOnlyString } from "../../utils/row-mappers";
import type { JustifyDelta, RelinkDelta, RestoreDelta } from "../../utils/absence/resolve-workday-absence-deltas";
import {
  productionAttendanceExistsForEmployeeWorkdaySql,
  productionAttendanceExistsForOperationWorkdaySql,
} from "../../utils/workdays/production-attendance-sql";

const BATCH_CHUNK_SIZE = 40;

const toIsoString = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

export type EmployeeWorkdayWithSchedule = EmployeeWorkday &
  EmployeeWorkdayScheduleContext & {
    operationId: string | null;
    serviceId: string | null;
  };

export const mapEmployeeWorkdayRow = (row: Record<string, unknown>): EmployeeWorkday => ({
  id: String(row.id),
  companyId: String(row.company_id),
  operationWorkdayId: String(row.operation_workday_id),
  operationAssignmentId: row.operation_assignment_id ? String(row.operation_assignment_id) : null,
  employeeId: String(row.employee_id),
  expectationStatus: String(row.expectation_status) as EmployeeWorkday["expectationStatus"],
  cancellationReason: row.cancellation_reason
    ? (String(row.cancellation_reason) as EmployeeWorkdayCancellationReason)
    : null,
  absenceRequestId: row.absence_request_id ? String(row.absence_request_id) : null,
  createdAt: toIsoString(row.created_at as Date | string),
  updatedAt: toIsoString(row.updated_at as Date | string),
});

const mapEmployeeWorkdayWithScheduleRow = (
  row: Record<string, unknown>,
): EmployeeWorkdayWithSchedule => ({
  ...mapEmployeeWorkdayRow(row),
  workDate: toDateOnlyString(row.work_date as Date | string),
  expectedStartAt: toIsoString(row.expected_start_at as Date | string),
  expectedEndAt: row.expected_end_at
    ? toIsoString(row.expected_end_at as Date | string)
    : null,
  earlyToleranceMinutes: Number(row.early_tolerance_minutes),
  lateToleranceMinutes: Number(row.late_tolerance_minutes),
  scheduleTimezone: row.schedule_timezone_snapshot
    ? String(row.schedule_timezone_snapshot)
    : "America/Argentina/Buenos_Aires",
  operationId: row.operation_id ? String(row.operation_id) : null,
  serviceId: row.service_id ? String(row.service_id) : null,
});

const WORKDAY_SCHEDULE_SELECT = `
  ow.work_date,
  ow.expected_start_at,
  ow.expected_end_at,
  ow.early_tolerance_minutes,
  ow.late_tolerance_minutes,
  ow.schedule_timezone_snapshot,
  ow.operation_id,
  i.service_id
`;

export type OccurrenceConfirmationState = "CONFIRMED" | "UNAVAILABLE" | "PENDING" | "NOT_EXPECTED";

export type OccurrenceConfirmOutcome =
  | "confirmed"
  | "already_confirmed"
  | "unavailable"
  | "not_eligible";

export const employeeWorkdayRepository = {
  /**
   * Occurrence confirmation / unavailability. Null when the workday does not exist.
   * Does not read operation_assignments.confirmed_at.
   */
  async readOccurrenceConfirmation(
    companyId: string,
    employeeWorkdayId: string,
  ): Promise<OccurrenceConfirmationState | null> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .query(`
        SELECT confirmed_at, unavailable_at, expectation_status
        FROM employee_workdays
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
      `);
    const row = result.recordset[0] as
      | { confirmed_at: Date | null; unavailable_at: Date | null; expectation_status: string }
      | undefined;
    if (!row) {
      return null;
    }
    if (String(row.expectation_status) !== "EXPECTED") {
      return "NOT_EXPECTED";
    }
    if (row.unavailable_at) {
      return "UNAVAILABLE";
    }
    if (row.confirmed_at) {
      return "CONFIRMED";
    }
    return "PENDING";
  },

  /**
   * CAS: PENDING → CONFIRMED on this workday only.
   * A concurrent unavailable write wins and is reported; the assignment row is not updated.
   */
  async markOccurrenceConfirmed(
    companyId: string,
    employeeWorkdayId: string,
  ): Promise<OccurrenceConfirmOutcome> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .query(`
        UPDATE employee_workdays
        SET confirmed_at = SYSUTCDATETIME(), updated_at = SYSUTCDATETIME()
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = N'EXPECTED'
          AND confirmed_at IS NULL
          AND unavailable_at IS NULL
      `);
    if ((result.rowsAffected[0] ?? 0) === 1) {
      return "confirmed";
    }

    const state = await this.readOccurrenceConfirmation(companyId, employeeWorkdayId);
    if (state === "CONFIRMED") {
      return "already_confirmed";
    }
    if (state === "UNAVAILABLE") {
      return "unavailable";
    }
    return "not_eligible";
  },

  /** Occurrence-level no-show marker; does not mutate the base assignment. */
  async markUnavailable(companyId: string, employeeWorkdayId: string): Promise<boolean> {
    const result = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .query(`
        UPDATE employee_workdays
        SET unavailable_at = SYSUTCDATETIME(), updated_at = SYSUTCDATETIME()
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = N'EXPECTED'
          AND unavailable_at IS NULL
          AND confirmed_at IS NULL
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async findByWorkdayAndEmployee(
    companyId: string,
    operationWorkdayId: string,
    employeeId: string,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("employeeId", sql.UniqueIdentifier, employeeId)
      .query(`
        SELECT *
        FROM employee_workdays
        WHERE company_id = @companyId
          AND operation_workday_id = @operationWorkdayId
          AND employee_id = @employeeId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async findByOperationAndEmployee(
    companyId: string,
    operationId: string,
    employeeId: string,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("employeeId", sql.UniqueIdentifier, employeeId)
      .query(`
        SELECT ew.*
        FROM employee_workdays ew
        INNER JOIN operation_workdays ow
          ON ow.id = ew.operation_workday_id
         AND ow.company_id = ew.company_id
        WHERE ew.company_id = @companyId
          AND ow.operation_id = @operationId
          AND ew.employee_id = @employeeId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async findByOperationAndEmployeeInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationId: string,
    employeeId: string,
  ): Promise<EmployeeWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("employeeId", sql.UniqueIdentifier, employeeId)
      .query(`
        SELECT ew.*
        FROM employee_workdays ew
        INNER JOIN operation_workdays ow
          ON ow.id = ew.operation_workday_id
         AND ow.company_id = ew.company_id
        WHERE ew.company_id = @companyId
          AND ow.operation_id = @operationId
          AND ew.employee_id = @employeeId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async findById(companyId: string, id: string): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        SELECT *
        FROM employee_workdays
        WHERE id = @id AND company_id = @companyId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async listByAssignmentInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    assignmentId: string,
  ): Promise<EmployeeWorkday[]> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("assignmentId", sql.UniqueIdentifier, assignmentId)
      .query(`
        SELECT *
        FROM employee_workdays
        WHERE company_id = @companyId
          AND operation_assignment_id = @assignmentId
      `);

    return result.recordset.map((row) => mapEmployeeWorkdayRow(row as Record<string, unknown>));
  },

  async findLatestIdByAssignment(
    companyId: string,
    assignmentId: string,
  ): Promise<string | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("assignmentId", sql.UniqueIdentifier, assignmentId)
      .query(`
        SELECT TOP 1 id
        FROM employee_workdays
        WHERE company_id = @companyId
          AND operation_assignment_id = @assignmentId
        ORDER BY created_at DESC
      `);
    const id = result.recordset[0]?.id;
    return id ? String(id) : null;
  },

  async hasAttendanceInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    employeeWorkdayId: string,
  ): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .query(`
        SELECT TOP 1 1 AS found
        FROM attendance_records
        WHERE company_id = @companyId
          AND employee_workday_id = @employeeWorkdayId
      `);

    return Boolean(result.recordset[0]);
  },

  async cancelExpectationInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    employeeWorkdayId: string,
    reason: EmployeeWorkdayCancellationReason,
  ): Promise<void> {
    await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("reason", sql.NVarChar(20), reason)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = 'CANCELLED',
            cancellation_reason = @reason,
            updated_at = SYSUTCDATETIME()
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'EXPECTED'
      `);
  },

  async insert(
    companyId: string,
    input: {
      operationWorkdayId: string;
      employeeId: string;
      operationAssignmentId?: string | null;
      expectationStatus?: EmployeeWorkday["expectationStatus"];
    },
  ): Promise<EmployeeWorkday> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, input.operationWorkdayId)
      .input("employeeId", sql.UniqueIdentifier, input.employeeId)
      .input("operationAssignmentId", sql.UniqueIdentifier, input.operationAssignmentId ?? null)
      .input("expectationStatus", sql.NVarChar(20), input.expectationStatus ?? "EXPECTED")
      .query(`
        INSERT INTO employee_workdays (
          company_id, operation_workday_id, employee_id, operation_assignment_id, expectation_status
        )
        OUTPUT INSERTED.*
        VALUES (
          @companyId, @operationWorkdayId, @employeeId, @operationAssignmentId, @expectationStatus
        )
      `);

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async insertInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    input: {
      operationWorkdayId: string;
      employeeId: string;
      operationAssignmentId?: string | null;
      expectationStatus?: EmployeeWorkday["expectationStatus"];
    },
  ): Promise<EmployeeWorkday> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, input.operationWorkdayId)
      .input("employeeId", sql.UniqueIdentifier, input.employeeId)
      .input("operationAssignmentId", sql.UniqueIdentifier, input.operationAssignmentId ?? null)
      .input("expectationStatus", sql.NVarChar(20), input.expectationStatus ?? "EXPECTED")
      .query(`
        INSERT INTO employee_workdays (
          company_id, operation_workday_id, employee_id, operation_assignment_id, expectation_status
        )
        OUTPUT INSERTED.*
        VALUES (
          @companyId, @operationWorkdayId, @employeeId, @operationAssignmentId, @expectationStatus
        )
      `);

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  /**
   * Set-based ensure of missing EXPECTED employee_workdays for active assignments
   * on a canonical ONE_TIME operation_workday. Existing rows are preserved.
   */
  async insertMissingForActiveAssignmentsInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    input: {
      operationId: string;
      operationWorkdayId: string;
      workDate: string;
    },
  ): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, input.operationId)
      .input("operationWorkdayId", sql.UniqueIdentifier, input.operationWorkdayId)
      .input("workDate", sql.Date, input.workDate)
      .query(`
        INSERT INTO employee_workdays (
          company_id, operation_workday_id, employee_id, operation_assignment_id, expectation_status
        )
        OUTPUT INSERTED.id
        SELECT
          @companyId,
          @operationWorkdayId,
          oa.employee_id,
          oa.id,
          N'EXPECTED'
        FROM operation_assignments oa
        WHERE oa.company_id = @companyId
          AND oa.operation_id = @operationId
          AND oa.cancelled_at IS NULL
          AND @workDate >= oa.valid_from
          AND (oa.valid_until IS NULL OR @workDate <= oa.valid_until)
          AND NOT EXISTS (
            SELECT 1
            FROM employee_workdays ew
            WHERE ew.company_id = @companyId
              AND ew.operation_workday_id = @operationWorkdayId
              AND ew.employee_id = oa.employee_id
          )
      `);

    return result.recordset.length;
  },

  async findByWorkdayAndEmployeeInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
    employeeId: string,
  ): Promise<EmployeeWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("employeeId", sql.UniqueIdentifier, employeeId)
      .query(`
        SELECT *
        FROM employee_workdays WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND operation_workday_id = @operationWorkdayId
          AND employee_id = @employeeId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async attachAssignment(
    companyId: string,
    employeeWorkdayId: string,
    operationAssignmentId: string,
  ): Promise<EmployeeWorkday> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("operationAssignmentId", sql.UniqueIdentifier, operationAssignmentId)
      .query(`
        UPDATE employee_workdays
        SET operation_assignment_id = @operationAssignmentId,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND operation_assignment_id IS NULL
      `);

    if (!result.recordset[0]) {
      throw new Error("EMPLOYEE_WORKDAY_ASSIGNMENT_ATTACH_FAILED");
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async attachAssignmentInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    employeeWorkdayId: string,
    operationAssignmentId: string,
  ): Promise<EmployeeWorkday> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("operationAssignmentId", sql.UniqueIdentifier, operationAssignmentId)
      .query(`
        UPDATE employee_workdays
        SET operation_assignment_id = @operationAssignmentId,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND operation_assignment_id IS NULL
      `);

    if (!result.recordset[0]) {
      throw new Error("EMPLOYEE_WORKDAY_ASSIGNMENT_ATTACH_FAILED");
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async hasAttendance(
    companyId: string,
    employeeWorkdayId: string,
  ): Promise<boolean> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .query(`
        SELECT TOP 1 1 AS found
        FROM attendance_records
        WHERE company_id = @companyId
          AND employee_workday_id = @employeeWorkdayId
      `);

    return Boolean(result.recordset[0]);
  },

  async cancelExpectedForWorkday(
    companyId: string,
    operationWorkdayId: string,
    reason: EmployeeWorkdayCancellationReason,
    excludeEmployeeWorkdayIdsWithAttendance: Set<string>,
  ): Promise<number> {
    const employeeWorkdays = await this.listByOperationWorkdayId(companyId, operationWorkdayId);
    let cancelled = 0;

    for (const employeeWorkday of employeeWorkdays) {
      if (employeeWorkday.expectationStatus !== "EXPECTED") {
        continue;
      }
      if (excludeEmployeeWorkdayIdsWithAttendance.has(employeeWorkday.id)) {
        continue;
      }

      const updated = await this.cancelExpectationWithReason(
        companyId,
        employeeWorkday.id,
        reason,
      );
      if (updated) {
        cancelled += 1;
      }
    }

    return cancelled;
  },

  async cancelExpectedForWorkdayInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
    reason: EmployeeWorkdayCancellationReason,
  ): Promise<number> {
    const employeeWorkdays = await this.listByOperationWorkdayIdInTransaction(
      companyId,
      transaction,
      operationWorkdayId,
    );
    let cancelled = 0;

    for (const employeeWorkday of employeeWorkdays) {
      if (employeeWorkday.expectationStatus !== "EXPECTED") {
        continue;
      }
      const hasAttendance = await this.hasAttendanceInTransaction(
        companyId,
        transaction,
        employeeWorkday.id,
      );
      if (hasAttendance) {
        continue;
      }

      await this.cancelExpectationInTransaction(
        companyId,
        transaction,
        employeeWorkday.id,
        reason,
      );
      cancelled += 1;
    }

    return cancelled;
  },

  async reactivateCancelledExpectationsForWorkdayInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
    reasons: readonly EmployeeWorkdayCancellationReason[],
  ): Promise<number> {
    if (reasons.length === 0) {
      return 0;
    }
    const request = new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId);

    const reasonParams = reasons.map((reason, index) => {
      const name = `reason${index}`;
      request.input(name, sql.NVarChar(20), reason);
      return `@${name}`;
    });

    const result = await request.query(`
      UPDATE employee_workdays
      SET expectation_status = 'EXPECTED',
          cancellation_reason = NULL,
          updated_at = SYSUTCDATETIME()
      OUTPUT INSERTED.id
      WHERE company_id = @companyId
        AND operation_workday_id = @operationWorkdayId
        AND expectation_status = 'CANCELLED'
        AND cancellation_reason IN (${reasonParams.join(", ")})
        AND NOT EXISTS (
          SELECT 1
          FROM attendance_records ar
          WHERE ar.company_id = @companyId
            AND ar.employee_workday_id = employee_workdays.id
        )
    `);

    return result.recordset.length;
  },

  async cancelExpectationWithReason(
    companyId: string,
    employeeWorkdayId: string,
    reason: EmployeeWorkdayCancellationReason,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("reason", sql.NVarChar(20), reason)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = 'CANCELLED',
            cancellation_reason = @reason,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'EXPECTED'
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async reactivateScheduleCancelledExpectation(
    companyId: string,
    employeeWorkdayId: string,
    operationAssignmentId: string,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("operationAssignmentId", sql.UniqueIdentifier, operationAssignmentId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = 'EXPECTED',
            cancellation_reason = NULL,
            operation_assignment_id = @operationAssignmentId,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'CANCELLED'
          AND cancellation_reason = 'SCHEDULE'
          AND NOT EXISTS (
            SELECT 1
            FROM attendance_records ar
            WHERE ar.company_id = @companyId
              AND ar.employee_workday_id = @employeeWorkdayId
          )
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  /**
   * Restores expectations cancelled by operation cancel (reason OPERATION).
   * Does not recreate rows. Skips expectations that already have production attendance.
   */
  async reactivateOperationCancelledForWorkday(
    companyId: string,
    operationWorkdayId: string,
    transaction?: sql.Transaction,
  ): Promise<number> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = N'EXPECTED',
            cancellation_reason = NULL,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.id
        WHERE company_id = @companyId
          AND operation_workday_id = @operationWorkdayId
          AND expectation_status = N'CANCELLED'
          AND cancellation_reason = N'OPERATION'
          AND NOT ${productionAttendanceExistsForEmployeeWorkdaySql(
            "employee_workdays.id",
            "employee_workdays.company_id",
          )}
      `);

    return result.recordset.length;
  },

  /**
   * Cancels EXPECTED rows on one workday when the workday still has no production
   * attendance at all. A VALID or PENDING_REVIEW punch on any expectation blocks
   * the whole update. JUSTIFIED rows are not touched.
   */
  async cancelExpectedWithoutProductionAttendanceInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
  ): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = N'CANCELLED',
            cancellation_reason = N'OPERATION',
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.id
        WHERE company_id = @companyId
          AND operation_workday_id = @operationWorkdayId
          AND expectation_status = N'EXPECTED'
          AND NOT ${productionAttendanceExistsForOperationWorkdaySql(
            "employee_workdays.operation_workday_id",
            "employee_workdays.company_id",
          )}
          AND NOT ${productionAttendanceExistsForEmployeeWorkdaySql(
            "employee_workdays.id",
            "employee_workdays.company_id",
          )}
      `);

    return result.recordset.length;
  },

  /**
   * Closes EXPECTED rows left on workdays already cancelled with reason OPERATION.
   * Does not touch JUSTIFIED. A production punch keeps that expectation open.
   */
  async cancelDanglingExpectedOnOperationCancelledWorkdaysInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationId: string,
  ): Promise<number> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = N'CANCELLED',
            cancellation_reason = N'OPERATION',
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.id
        WHERE company_id = @companyId
          AND expectation_status = N'EXPECTED'
          AND NOT ${productionAttendanceExistsForEmployeeWorkdaySql(
            "employee_workdays.id",
            "employee_workdays.company_id",
          )}
          AND EXISTS (
            SELECT 1
            FROM operation_workdays ow
            WHERE ow.id = employee_workdays.operation_workday_id
              AND ow.company_id = employee_workdays.company_id
              AND ow.operation_id = @operationId
              AND ow.status = N'CANCELLED'
              AND ow.cancellation_reason = N'OPERATION'
          )
      `);

    return result.recordset.length;
  },

  async reactivateAssignmentCancelledExpectation(
    companyId: string,
    employeeWorkdayId: string,
    operationAssignmentId: string,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("operationAssignmentId", sql.UniqueIdentifier, operationAssignmentId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = 'EXPECTED',
            cancellation_reason = NULL,
            operation_assignment_id = @operationAssignmentId,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'CANCELLED'
          AND (cancellation_reason = 'ASSIGNMENT' OR cancellation_reason IS NULL)
          AND NOT EXISTS (
            SELECT 1
            FROM attendance_records ar
            WHERE ar.company_id = @companyId
              AND ar.employee_workday_id = @employeeWorkdayId
          )
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async reactivateAssignmentCancelledExpectationInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    employeeWorkdayId: string,
    operationAssignmentId: string,
  ): Promise<EmployeeWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("operationAssignmentId", sql.UniqueIdentifier, operationAssignmentId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = 'EXPECTED',
            cancellation_reason = NULL,
            operation_assignment_id = @operationAssignmentId,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'CANCELLED'
          AND (cancellation_reason = 'ASSIGNMENT' OR cancellation_reason IS NULL)
          AND NOT EXISTS (
            SELECT 1
            FROM attendance_records ar
            WHERE ar.company_id = @companyId
              AND ar.employee_workday_id = @employeeWorkdayId
          )
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async listByOperationWorkdayIds(
    companyId: string,
    operationWorkdayIds: string[],
  ): Promise<EmployeeWorkday[]> {
    if (operationWorkdayIds.length === 0) {
      return [];
    }

    const pool = getPool();
    const request = pool.request().input("companyId", sql.UniqueIdentifier, companyId);
    const placeholders = operationWorkdayIds.map((id, index) => {
      const param = `workdayId${index}`;
      request.input(param, sql.UniqueIdentifier, id);
      return `@${param}`;
    });

    const result = await request.query(`
      SELECT *
      FROM employee_workdays
      WHERE company_id = @companyId
        AND operation_workday_id IN (${placeholders.join(", ")})
    `);

    return result.recordset.map((row) => mapEmployeeWorkdayRow(row as Record<string, unknown>));
  },

  async listAttendancePresenceForEmployeeWorkdayIds(
    companyId: string,
    employeeWorkdayIds: string[],
  ): Promise<Set<string>> {
    if (employeeWorkdayIds.length === 0) {
      return new Set();
    }

    const pool = getPool();
    const request = pool.request().input("companyId", sql.UniqueIdentifier, companyId);
    const placeholders = employeeWorkdayIds.map((id, index) => {
      const param = `employeeWorkdayId${index}`;
      request.input(param, sql.UniqueIdentifier, id);
      return `@${param}`;
    });

    const result = await request.query(`
      SELECT DISTINCT employee_workday_id
      FROM attendance_records
      WHERE company_id = @companyId
        AND employee_workday_id IN (${placeholders.join(", ")})
    `);

    return new Set(result.recordset.map((row) => String(row.employee_workday_id)));
  },

  async listEmployeeSummariesByOperationWorkdayId(
    companyId: string,
    operationWorkdayId: string,
  ): Promise<
    Array<{
      employeeWorkdayId: string;
      employeeId: string;
      employeeName: string;
      expectationStatus: string;
      cancellationReason: string | null;
      absenceRequestId: string | null;
      absenceTypeName: string | null;
      absenceStartDate: string | null;
      absenceEndDate: string | null;
      hasAttendance: boolean;
    }>
  > {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT ew.id AS employee_workday_id,
               ew.employee_id,
               e.name AS employee_name,
               ew.expectation_status,
               ew.cancellation_reason,
               ew.absence_request_id,
               at.name AS absence_type_name,
               ar_abs.start_date AS absence_start_date,
               ar_abs.end_date AS absence_end_date,
               CASE WHEN ar.id IS NOT NULL THEN 1 ELSE 0 END AS has_attendance
        FROM employee_workdays ew
        INNER JOIN employees e
          ON e.id = ew.employee_id
         AND e.company_id = ew.company_id
        LEFT JOIN absence_requests ar_abs
          ON ar_abs.id = ew.absence_request_id
         AND ar_abs.company_id = ew.company_id
        LEFT JOIN absence_types at
          ON at.id = ar_abs.absence_type_id
         AND at.company_id = ew.company_id
        LEFT JOIN attendance_records ar
          ON ar.employee_workday_id = ew.id
         AND ar.company_id = ew.company_id
        WHERE ew.company_id = @companyId
          AND ew.operation_workday_id = @operationWorkdayId
        ORDER BY e.name ASC
      `);

    return result.recordset.map((row) => ({
      employeeWorkdayId: String(row.employee_workday_id),
      employeeId: String(row.employee_id),
      employeeName: String(row.employee_name),
      expectationStatus: String(row.expectation_status),
      cancellationReason: row.cancellation_reason ? String(row.cancellation_reason) : null,
      absenceRequestId: row.absence_request_id ? String(row.absence_request_id) : null,
      absenceTypeName: row.absence_type_name ? String(row.absence_type_name) : null,
      absenceStartDate: row.absence_start_date
        ? String(row.absence_start_date).slice(0, 10)
        : null,
      absenceEndDate: row.absence_end_date ? String(row.absence_end_date).slice(0, 10) : null,
      hasAttendance: Boolean(row.has_attendance),
    }));
  },

  async listByOperationWorkdayId(
    companyId: string,
    operationWorkdayId: string,
  ): Promise<EmployeeWorkday[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT *
        FROM employee_workdays
        WHERE company_id = @companyId
          AND operation_workday_id = @operationWorkdayId
      `);

    return result.recordset.map((row) => mapEmployeeWorkdayRow(row as Record<string, unknown>));
  },

  async listByOperationWorkdayIdInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
  ): Promise<EmployeeWorkday[]> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT *
        FROM employee_workdays WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND operation_workday_id = @operationWorkdayId
      `);

    return result.recordset.map((row) => mapEmployeeWorkdayRow(row as Record<string, unknown>));
  },

  async countScheduledEmployeesByWorkdayIds(
    companyId: string,
    operationWorkdayIds: string[],
  ): Promise<Map<string, number>> {
    if (operationWorkdayIds.length === 0) {
      return new Map();
    }

    const pool = getPool();
    const request = pool.request().input("companyId", sql.UniqueIdentifier, companyId);
    const placeholders = operationWorkdayIds.map((id, index) => {
      const param = `workdayId${index}`;
      request.input(param, sql.UniqueIdentifier, id);
      return `@${param}`;
    });

    const result = await request.query(`
      SELECT operation_workday_id, COUNT(*) AS total
      FROM employee_workdays
      WHERE company_id = @companyId
        AND operation_workday_id IN (${placeholders.join(", ")})
        AND expectation_status <> 'CANCELLED'
      GROUP BY operation_workday_id
    `);

    const counts = new Map<string, number>();
    for (const row of result.recordset) {
      counts.set(String(row.operation_workday_id), Number(row.total));
    }
    return counts;
  },

  isDuplicateKeyError,

  async justifyExpectation(
    companyId: string,
    employeeWorkdayId: string,
    absenceRequestId: string,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("absenceRequestId", sql.UniqueIdentifier, absenceRequestId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = 'JUSTIFIED',
            absence_request_id = @absenceRequestId,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'EXPECTED'
          AND NOT EXISTS (
            SELECT 1
            FROM attendance_records ar
            WHERE ar.company_id = @companyId
              AND ar.employee_workday_id = @employeeWorkdayId
          )
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async relinkJustifiedExpectation(
    companyId: string,
    employeeWorkdayId: string,
    absenceRequestId: string,
    currentAbsenceRequestId?: string | null,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const request = pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("absenceRequestId", sql.UniqueIdentifier, absenceRequestId);

    const currentAbsenceClause = currentAbsenceRequestId
      ? "AND absence_request_id = @currentAbsenceRequestId"
      : "";
    if (currentAbsenceRequestId) {
      request.input("currentAbsenceRequestId", sql.UniqueIdentifier, currentAbsenceRequestId);
    }

    const result = await request.query(`
        UPDATE employee_workdays
        SET absence_request_id = @absenceRequestId,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'JUSTIFIED'
          ${currentAbsenceClause}
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async restoreJustifiedExpectation(
    companyId: string,
    employeeWorkdayId: string,
    absenceRequestId: string,
  ): Promise<EmployeeWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeWorkdayId", sql.UniqueIdentifier, employeeWorkdayId)
      .input("absenceRequestId", sql.UniqueIdentifier, absenceRequestId)
      .query(`
        UPDATE employee_workdays
        SET expectation_status = 'EXPECTED',
            absence_request_id = NULL,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @employeeWorkdayId
          AND expectation_status = 'JUSTIFIED'
          AND absence_request_id = @absenceRequestId
          AND NOT EXISTS (
            SELECT 1
            FROM attendance_records ar
            WHERE ar.company_id = @companyId
              AND ar.employee_workday_id = @employeeWorkdayId
          )
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapEmployeeWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async listWithWorkDatesByEmployeeAndDateRange(
    companyId: string,
    employeeId: string,
    dateFrom: string,
    dateTo: string,
  ): Promise<EmployeeWorkdayWithSchedule[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employeeId)
      .input("dateFrom", sql.Date, dateFrom)
      .input("dateTo", sql.Date, dateTo)
      .query(`
        SELECT ew.*,
               ${WORKDAY_SCHEDULE_SELECT}
        FROM employee_workdays ew
        INNER JOIN operation_workdays ow
          ON ow.id = ew.operation_workday_id
         AND ow.company_id = ew.company_id
        INNER JOIN scheduled_operations i
          ON i.id = ow.operation_id
         AND i.company_id = ew.company_id
        WHERE ew.company_id = @companyId
          AND ew.employee_id = @employeeId
          AND ow.work_date >= @dateFrom
          AND ow.work_date <= @dateTo
      `);

    return result.recordset.map((row) =>
      mapEmployeeWorkdayWithScheduleRow(row as Record<string, unknown>),
    );
  },

  async listWithWorkDatesByEmployeesAndDateRange(
    companyId: string,
    employeeIds: string[],
    dateFrom: string,
    dateTo: string,
  ): Promise<EmployeeWorkdayWithSchedule[]> {
    if (employeeIds.length === 0) {
      return [];
    }

    const pool = getPool();
    const request = pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("dateFrom", sql.Date, dateFrom)
      .input("dateTo", sql.Date, dateTo);

    const placeholders = employeeIds.map((employeeId, index) => {
      const param = `employeeId${index}`;
      request.input(param, sql.UniqueIdentifier, employeeId);
      return `@${param}`;
    });

    const result = await request.query(`
      SELECT ew.*,
             ${WORKDAY_SCHEDULE_SELECT}
      FROM employee_workdays ew
      INNER JOIN operation_workdays ow
        ON ow.id = ew.operation_workday_id
       AND ow.company_id = ew.company_id
      INNER JOIN scheduled_operations i
        ON i.id = ow.operation_id
       AND i.company_id = ew.company_id
      WHERE ew.company_id = @companyId
        AND ew.employee_id IN (${placeholders.join(", ")})
        AND ow.work_date >= @dateFrom
        AND ow.work_date <= @dateTo
    `);

    return result.recordset.map((row) =>
      mapEmployeeWorkdayWithScheduleRow(row as Record<string, unknown>),
    );
  },

  async listWithWorkDatesByAbsenceRequestId(
    companyId: string,
    absenceRequestId: string,
  ): Promise<EmployeeWorkdayWithSchedule[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("absenceRequestId", sql.UniqueIdentifier, absenceRequestId)
      .query(`
        SELECT ew.*,
               ${WORKDAY_SCHEDULE_SELECT}
        FROM employee_workdays ew
        INNER JOIN operation_workdays ow
          ON ow.id = ew.operation_workday_id
         AND ow.company_id = ew.company_id
        INNER JOIN scheduled_operations i
          ON i.id = ow.operation_id
         AND i.company_id = ew.company_id
        WHERE ew.company_id = @companyId
          AND ew.absence_request_id = @absenceRequestId
      `);

    return result.recordset.map((row) =>
      mapEmployeeWorkdayWithScheduleRow(row as Record<string, unknown>),
    );
  },

  async listWithWorkDatesByEmployeeWorkdayIds(
    companyId: string,
    employeeWorkdayIds: string[],
  ): Promise<EmployeeWorkdayWithSchedule[]> {
    if (employeeWorkdayIds.length === 0) {
      return [];
    }

    const pool = getPool();
    const request = pool.request().input("companyId", sql.UniqueIdentifier, companyId);
    const placeholders = employeeWorkdayIds.map((id, index) => {
      const param = `employeeWorkdayId${index}`;
      request.input(param, sql.UniqueIdentifier, id);
      return `@${param}`;
    });

    const result = await request.query(`
      SELECT ew.*,
             ${WORKDAY_SCHEDULE_SELECT}
      FROM employee_workdays ew
      INNER JOIN operation_workdays ow
        ON ow.id = ew.operation_workday_id
       AND ow.company_id = ew.company_id
      INNER JOIN scheduled_operations i
        ON i.id = ow.operation_id
       AND i.company_id = ew.company_id
      WHERE ew.company_id = @companyId
        AND ew.id IN (${placeholders.join(", ")})
    `);

    return result.recordset.map((row) =>
      mapEmployeeWorkdayWithScheduleRow(row as Record<string, unknown>),
    );
  },

  async batchJustifyExpectations(
    companyId: string,
    deltas: JustifyDelta[],
  ): Promise<{ updated: number; raceConflicts: number }> {
    if (deltas.length === 0) {
      return { updated: 0, raceConflicts: 0 };
    }

    let updated = 0;
    for (let offset = 0; offset < deltas.length; offset += BATCH_CHUNK_SIZE) {
      const chunk = deltas.slice(offset, offset + BATCH_CHUNK_SIZE);
      const pool = getPool();
      const request = pool.request().input("companyId", sql.UniqueIdentifier, companyId);
      const sourceRows = chunk
        .map((delta, index) => {
          const workdayParam = `employeeWorkdayId${index}`;
          const absenceParam = `absenceRequestId${index}`;
          request.input(workdayParam, sql.UniqueIdentifier, delta.employeeWorkdayId);
          request.input(absenceParam, sql.UniqueIdentifier, delta.absenceRequestId);
          return `(@${workdayParam}, @${absenceParam})`;
        })
        .join(", ");

      const result = await request.query(`
        UPDATE ew
        SET expectation_status = 'JUSTIFIED',
            absence_request_id = src.absence_request_id,
            updated_at = SYSUTCDATETIME()
        FROM employee_workdays ew
        INNER JOIN (
          SELECT *
          FROM (VALUES ${sourceRows}) AS payload(employee_workday_id, absence_request_id)
        ) AS src
          ON src.employee_workday_id = ew.id
        WHERE ew.company_id = @companyId
          AND ew.expectation_status = 'EXPECTED'
          AND NOT EXISTS (
            SELECT 1
            FROM attendance_records ar
            WHERE ar.company_id = @companyId
              AND ar.employee_workday_id = ew.id
          )
      `);

      updated += Number(result.rowsAffected[0] ?? 0);
    }

    return {
      updated,
      raceConflicts: Math.max(deltas.length - updated, 0),
    };
  },

  async batchRelinkJustifiedExpectations(
    companyId: string,
    deltas: RelinkDelta[],
  ): Promise<number> {
    if (deltas.length === 0) {
      return 0;
    }

    let updated = 0;
    for (let offset = 0; offset < deltas.length; offset += BATCH_CHUNK_SIZE) {
      const chunk = deltas.slice(offset, offset + BATCH_CHUNK_SIZE);
      const pool = getPool();
      const request = pool.request().input("companyId", sql.UniqueIdentifier, companyId);
      const sourceRows = chunk
        .map((delta, index) => {
          const workdayParam = `employeeWorkdayId${index}`;
          const nextAbsenceParam = `nextAbsenceRequestId${index}`;
          const currentAbsenceParam = `currentAbsenceRequestId${index}`;
          request.input(workdayParam, sql.UniqueIdentifier, delta.employeeWorkdayId);
          request.input(nextAbsenceParam, sql.UniqueIdentifier, delta.nextAbsenceRequestId);
          request.input(currentAbsenceParam, sql.UniqueIdentifier, delta.currentAbsenceRequestId);
          return `(@${workdayParam}, @${nextAbsenceParam}, @${currentAbsenceParam})`;
        })
        .join(", ");

      const result = await request.query(`
        UPDATE ew
        SET absence_request_id = src.next_absence_request_id,
            updated_at = SYSUTCDATETIME()
        FROM employee_workdays ew
        INNER JOIN (
          SELECT *
          FROM (VALUES ${sourceRows}) AS payload(employee_workday_id, next_absence_request_id, current_absence_request_id)
        ) AS src
          ON src.employee_workday_id = ew.id
         AND src.current_absence_request_id = ew.absence_request_id
        WHERE ew.company_id = @companyId
          AND ew.expectation_status = 'JUSTIFIED'
      `);

      updated += Number(result.rowsAffected[0] ?? 0);
    }

    return updated;
  },

  async batchRestoreJustifiedExpectations(
    companyId: string,
    deltas: RestoreDelta[],
  ): Promise<number> {
    if (deltas.length === 0) {
      return 0;
    }

    let updated = 0;
    for (let offset = 0; offset < deltas.length; offset += BATCH_CHUNK_SIZE) {
      const chunk = deltas.slice(offset, offset + BATCH_CHUNK_SIZE);
      const pool = getPool();
      const request = pool.request().input("companyId", sql.UniqueIdentifier, companyId);
      const sourceRows = chunk
        .map((delta, index) => {
          const workdayParam = `employeeWorkdayId${index}`;
          const absenceParam = `absenceRequestId${index}`;
          request.input(workdayParam, sql.UniqueIdentifier, delta.employeeWorkdayId);
          request.input(absenceParam, sql.UniqueIdentifier, delta.absenceRequestId);
          return `(@${workdayParam}, @${absenceParam})`;
        })
        .join(", ");

      const result = await request.query(`
        UPDATE ew
        SET expectation_status = 'EXPECTED',
            absence_request_id = NULL,
            updated_at = SYSUTCDATETIME()
        FROM employee_workdays ew
        INNER JOIN (
          SELECT *
          FROM (VALUES ${sourceRows}) AS payload(employee_workday_id, absence_request_id)
        ) AS src
          ON src.employee_workday_id = ew.id
         AND src.absence_request_id = ew.absence_request_id
        WHERE ew.company_id = @companyId
          AND ew.expectation_status = 'JUSTIFIED'
          AND NOT EXISTS (
            SELECT 1
            FROM attendance_records ar
            WHERE ar.company_id = @companyId
              AND ar.employee_workday_id = ew.id
          )
      `);

      updated += Number(result.rowsAffected[0] ?? 0);
    }

    return updated;
  },
};
