import sql from "mssql";
import { getPool } from "../../database/connection";
import type { OperationWorkdayCancellationReason } from "../../constants/workday-cancellation-reason";
import type { OperationWorkday } from "../../types/workday";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";
import { toDateOnlyString } from "../../utils/row-mappers";
import { assertWorkdayWriteAllowed } from "./operation-schedule-mode.repository";
import {
  justifiedExpectationExistsForOperationWorkdaySql,
  productionAttendanceExistsForOperationWorkdaySql,
} from "../../utils/workdays/production-attendance-sql";

const requestFrom = (transaction?: sql.Transaction) =>
  transaction ? new sql.Request(transaction) : getPool().request();

const toIsoString = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

export const mapOperationWorkdayRow = (row: Record<string, unknown>): OperationWorkday => ({
  id: String(row.id),
  companyId: String(row.company_id),
  operationId: String(row.operation_id),
  workDate: toDateOnlyString(row.work_date as Date | string),
  operationShiftId: row.operation_shift_id ? String(row.operation_shift_id) : null,
  operationShiftVersionId: row.operation_shift_version_id
    ? String(row.operation_shift_version_id)
    : null,
  shiftCodeSnapshot: row.shift_code_snapshot ? String(row.shift_code_snapshot) : null,
  shiftNameSnapshot: row.shift_name_snapshot ? String(row.shift_name_snapshot) : null,
  expectedStartAt: toIsoString(row.expected_start_at as Date | string),
  expectedEndAt: row.expected_end_at
    ? toIsoString(row.expected_end_at as Date | string)
    : null,
  earlyToleranceMinutes: Number(row.early_tolerance_minutes),
  lateToleranceMinutes: Number(row.late_tolerance_minutes),
  scheduleVersion: Number(row.schedule_version),
  scheduleSourceSnapshot: row.schedule_source_snapshot
    ? (String(row.schedule_source_snapshot) as OperationWorkday["scheduleSourceSnapshot"])
    : null,
  scheduleTimezoneSnapshot: row.schedule_timezone_snapshot
    ? String(row.schedule_timezone_snapshot)
    : null,
  status: String(row.status) as OperationWorkday["status"],
  cancellationReason: row.cancellation_reason
    ? (String(row.cancellation_reason) as OperationWorkdayCancellationReason)
    : null,
  createdAt: toIsoString(row.created_at as Date | string),
  updatedAt: toIsoString(row.updated_at as Date | string),
});

export const operationWorkdayRepository = {
  /**
   * SINGLE-mode only: returns the shiftless workday for (operation, date).
   * Filters `operation_shift_id IS NULL`. Do not use for MULTI_SHIFT — use
   * `findByOperationWorkDateAndShift` or `listByOperationAndWorkDate` instead.
   */
  async findByOperationAndWorkDate(
    companyId: string,
    operationId: string,
    workDate: string,
  ): Promise<OperationWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("workDate", sql.Date, workDate)
      .query(`
        SELECT *
        FROM operation_workdays
        WHERE company_id = @companyId
          AND operation_id = @operationId
          AND work_date = @workDate
          AND operation_shift_id IS NULL
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async findByOperationWorkDateAndShift(
    companyId: string,
    operationId: string,
    workDate: string,
    operationShiftId: string,
  ): Promise<OperationWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("workDate", sql.Date, workDate)
      .input("operationShiftId", sql.UniqueIdentifier, operationShiftId)
      .query(`
        SELECT *
        FROM operation_workdays
        WHERE company_id = @companyId
          AND operation_id = @operationId
          AND work_date = @workDate
          AND operation_shift_id = @operationShiftId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  /** All shift workdays (and any shiftless rows) for an operation on a calendar date. */
  async listByOperationAndWorkDate(
    companyId: string,
    operationId: string,
    workDate: string,
  ): Promise<OperationWorkday[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("workDate", sql.Date, workDate)
      .query(`
        SELECT *
        FROM operation_workdays
        WHERE company_id = @companyId
          AND operation_id = @operationId
          AND work_date = @workDate
        ORDER BY operation_shift_id ASC
      `);

    return result.recordset.map((row) =>
      mapOperationWorkdayRow(row as Record<string, unknown>),
    );
  },

  async findById(companyId: string, id: string): Promise<OperationWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        SELECT *
        FROM operation_workdays
        WHERE id = @id AND company_id = @companyId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async findByIdInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    id: string,
  ): Promise<OperationWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("id", sql.UniqueIdentifier, id)
      .query(`
        SELECT *
        FROM operation_workdays WITH (UPDLOCK, HOLDLOCK)
        WHERE id = @id AND company_id = @companyId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async insert(
    companyId: string,
    input: {
      operationId: string;
      workDate: string;
      expectedStartAt: Date;
      expectedEndAt: Date | null;
      earlyToleranceMinutes: number;
      lateToleranceMinutes: number;
      scheduleVersion: number;
      scheduleSourceSnapshot?: OperationWorkday["scheduleSourceSnapshot"];
      scheduleTimezoneSnapshot?: string | null;
      status?: OperationWorkday["status"];
      /** Phase 1 productive path must leave this unset/null (SINGLE mode). */
      operationShiftId?: string | null;
      operationShiftVersionId?: string | null;
      shiftCodeSnapshot?: string | null;
      shiftNameSnapshot?: string | null;
    },
  ): Promise<OperationWorkday> {
    // Phase 1: legacy writers only create shiftless workdays; MULTI_SHIFT is blocked here.
    await assertWorkdayWriteAllowed(companyId, input.operationId, input.operationShiftId ?? null);

    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, input.operationId)
      .input("workDate", sql.Date, input.workDate)
      .input("operationShiftId", sql.UniqueIdentifier, input.operationShiftId ?? null)
      .input(
        "operationShiftVersionId",
        sql.UniqueIdentifier,
        input.operationShiftVersionId ?? null,
      )
      .input("shiftCodeSnapshot", sql.NVarChar(80), input.shiftCodeSnapshot ?? null)
      .input("shiftNameSnapshot", sql.NVarChar(200), input.shiftNameSnapshot ?? null)
      .input("expectedStartAt", sql.DateTime2, input.expectedStartAt)
      .input("expectedEndAt", sql.DateTime2, input.expectedEndAt)
      .input("earlyToleranceMinutes", sql.Int, input.earlyToleranceMinutes)
      .input("lateToleranceMinutes", sql.Int, input.lateToleranceMinutes)
      .input("scheduleVersion", sql.Int, input.scheduleVersion)
      .input("scheduleSourceSnapshot", sql.NVarChar(20), input.scheduleSourceSnapshot ?? null)
      .input("scheduleTimezoneSnapshot", sql.NVarChar(80), input.scheduleTimezoneSnapshot ?? null)
      .input("status", sql.NVarChar(20), input.status ?? "ACTIVE")
      .query(`
        INSERT INTO operation_workdays (
          company_id, operation_id, work_date,
          operation_shift_id, operation_shift_version_id,
          shift_code_snapshot, shift_name_snapshot,
          expected_start_at, expected_end_at,
          early_tolerance_minutes, late_tolerance_minutes, schedule_version,
          schedule_source_snapshot, schedule_timezone_snapshot, status
        )
        OUTPUT INSERTED.*
        VALUES (
          @companyId, @operationId, @workDate,
          @operationShiftId, @operationShiftVersionId,
          @shiftCodeSnapshot, @shiftNameSnapshot,
          @expectedStartAt, @expectedEndAt,
          @earlyToleranceMinutes, @lateToleranceMinutes, @scheduleVersion,
          @scheduleSourceSnapshot, @scheduleTimezoneSnapshot, @status
        )
      `);

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async insertInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    input: {
      operationId: string;
      workDate: string;
      expectedStartAt: Date;
      expectedEndAt: Date | null;
      earlyToleranceMinutes: number;
      lateToleranceMinutes: number;
      scheduleVersion: number;
      scheduleSourceSnapshot?: OperationWorkday["scheduleSourceSnapshot"];
      scheduleTimezoneSnapshot?: string | null;
      status?: OperationWorkday["status"];
      operationShiftId?: string | null;
      operationShiftVersionId?: string | null;
      shiftCodeSnapshot?: string | null;
      shiftNameSnapshot?: string | null;
    },
  ): Promise<OperationWorkday> {
    await assertWorkdayWriteAllowed(
      companyId,
      input.operationId,
      input.operationShiftId ?? null,
      transaction,
    );

    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, input.operationId)
      .input("workDate", sql.Date, input.workDate)
      .input("operationShiftId", sql.UniqueIdentifier, input.operationShiftId ?? null)
      .input(
        "operationShiftVersionId",
        sql.UniqueIdentifier,
        input.operationShiftVersionId ?? null,
      )
      .input("shiftCodeSnapshot", sql.NVarChar(80), input.shiftCodeSnapshot ?? null)
      .input("shiftNameSnapshot", sql.NVarChar(200), input.shiftNameSnapshot ?? null)
      .input("expectedStartAt", sql.DateTime2, input.expectedStartAt)
      .input("expectedEndAt", sql.DateTime2, input.expectedEndAt)
      .input("earlyToleranceMinutes", sql.Int, input.earlyToleranceMinutes)
      .input("lateToleranceMinutes", sql.Int, input.lateToleranceMinutes)
      .input("scheduleVersion", sql.Int, input.scheduleVersion)
      .input("scheduleSourceSnapshot", sql.NVarChar(20), input.scheduleSourceSnapshot ?? null)
      .input("scheduleTimezoneSnapshot", sql.NVarChar(80), input.scheduleTimezoneSnapshot ?? null)
      .input("status", sql.NVarChar(20), input.status ?? "ACTIVE")
      .query(`
        INSERT INTO operation_workdays (
          company_id, operation_id, work_date,
          operation_shift_id, operation_shift_version_id,
          shift_code_snapshot, shift_name_snapshot,
          expected_start_at, expected_end_at,
          early_tolerance_minutes, late_tolerance_minutes, schedule_version,
          schedule_source_snapshot, schedule_timezone_snapshot, status
        )
        OUTPUT INSERTED.*
        VALUES (
          @companyId, @operationId, @workDate,
          @operationShiftId, @operationShiftVersionId,
          @shiftCodeSnapshot, @shiftNameSnapshot,
          @expectedStartAt, @expectedEndAt,
          @earlyToleranceMinutes, @lateToleranceMinutes, @scheduleVersion,
          @scheduleSourceSnapshot, @scheduleTimezoneSnapshot, @status
        )
      `);

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  /**
   * SINGLE-mode only (operation_shift_id IS NULL). See findByOperationAndWorkDate.
   */
  async findByOperationAndWorkDateInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationId: string,
    workDate: string,
  ): Promise<OperationWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("workDate", sql.Date, workDate)
      .query(`
        SELECT *
        FROM operation_workdays WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND operation_id = @operationId
          AND work_date = @workDate
          AND operation_shift_id IS NULL
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async findByOperationWorkDateAndShiftInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationId: string,
    workDate: string,
    operationShiftId: string,
  ): Promise<OperationWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("workDate", sql.Date, workDate)
      .input("operationShiftId", sql.UniqueIdentifier, operationShiftId)
      .query(`
        SELECT *
        FROM operation_workdays WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND operation_id = @operationId
          AND work_date = @workDate
          AND operation_shift_id = @operationShiftId
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async listByOperationId(companyId: string, operationId: string): Promise<OperationWorkday[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .query(`
        SELECT *
        FROM operation_workdays
        WHERE company_id = @companyId
          AND operation_id = @operationId
        ORDER BY work_date ASC
      `);

    return result.recordset.map((row) =>
      mapOperationWorkdayRow(row as Record<string, unknown>),
    );
  },

  async listByOperationIdInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationId: string,
  ): Promise<OperationWorkday[]> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .query(`
        SELECT *
        FROM operation_workdays WITH (UPDLOCK, HOLDLOCK)
        WHERE company_id = @companyId
          AND operation_id = @operationId
        ORDER BY work_date ASC
      `);

    return result.recordset.map((row) =>
      mapOperationWorkdayRow(row as Record<string, unknown>),
    );
  },

  async listByOperationAndDateRange(
    companyId: string,
    operationId: string,
    rangeStart: string,
    rangeEnd: string,
  ): Promise<OperationWorkday[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("rangeStart", sql.Date, rangeStart)
      .input("rangeEnd", sql.Date, rangeEnd)
      .query(`
        SELECT *
        FROM operation_workdays
        WHERE company_id = @companyId
          AND operation_id = @operationId
          AND work_date >= @rangeStart
          AND work_date <= @rangeEnd
        ORDER BY work_date ASC
      `);

    return result.recordset.map((row) =>
      mapOperationWorkdayRow(row as Record<string, unknown>),
    );
  },

  async hasAttendanceForWorkday(companyId: string, operationWorkdayId: string): Promise<boolean> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT TOP 1 1 AS found
        FROM employee_workdays ew
        INNER JOIN attendance_records ar
          ON ar.employee_workday_id = ew.id
         AND ar.company_id = ew.company_id
        WHERE ew.company_id = @companyId
          AND ew.operation_workday_id = @operationWorkdayId
      `);

    return Boolean(result.recordset[0]);
  },

  async hasAttendanceForWorkdayInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
  ): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT TOP 1 1 AS found
        FROM employee_workdays ew
        INNER JOIN attendance_records ar
          ON ar.employee_workday_id = ew.id
         AND ar.company_id = ew.company_id
        WHERE ew.company_id = @companyId
          AND ew.operation_workday_id = @operationWorkdayId
      `);

    return Boolean(result.recordset[0]);
  },

  /**
   * In-place ONE_TIME schedule reconciliation: updates work_date + snapshot on the
   * canonical workday row so employee_workdays keep their operation_workday_id.
   */
  async updateWorkDateAndSnapshotInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
    input: {
      workDate: string;
      expectedStartAt: Date;
      expectedEndAt: Date | null;
      earlyToleranceMinutes: number;
      lateToleranceMinutes: number;
      /** Exact current version for optimistic CAS (with pessimistic op lock). */
      expectedScheduleVersion: number;
      /** Next version; equals expected when reminder schedule did not change. */
      nextScheduleVersion: number;
      scheduleTimezoneSnapshot: string;
      status?: OperationWorkday["status"];
    },
  ): Promise<OperationWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("workDate", sql.Date, input.workDate)
      .input("expectedStartAt", sql.DateTime2, input.expectedStartAt)
      .input("expectedEndAt", sql.DateTime2, input.expectedEndAt)
      .input("earlyToleranceMinutes", sql.Int, input.earlyToleranceMinutes)
      .input("lateToleranceMinutes", sql.Int, input.lateToleranceMinutes)
      .input("expectedScheduleVersion", sql.Int, input.expectedScheduleVersion)
      .input("nextScheduleVersion", sql.Int, input.nextScheduleVersion)
      .input("scheduleTimezoneSnapshot", sql.NVarChar(80), input.scheduleTimezoneSnapshot)
      .input("status", sql.NVarChar(20), input.status ?? "ACTIVE")
      .query(`
        UPDATE operation_workdays
        SET work_date = @workDate,
            expected_start_at = @expectedStartAt,
            expected_end_at = @expectedEndAt,
            early_tolerance_minutes = @earlyToleranceMinutes,
            late_tolerance_minutes = @lateToleranceMinutes,
            schedule_version = @nextScheduleVersion,
            schedule_timezone_snapshot = @scheduleTimezoneSnapshot,
            status = @status,
            cancellation_reason = CASE WHEN @status = 'ACTIVE' THEN NULL ELSE cancellation_reason END,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND schedule_version = @expectedScheduleVersion
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async updateSnapshot(
    companyId: string,
    operationWorkdayId: string,
    input: {
      expectedStartAt: Date;
      expectedEndAt: Date | null;
      earlyToleranceMinutes: number;
      lateToleranceMinutes: number;
      scheduleVersion: number;
      scheduleSourceSnapshot: OperationWorkday["scheduleSourceSnapshot"];
      scheduleTimezoneSnapshot: string;
      status: OperationWorkday["status"];
      operationShiftVersionId?: string | null;
      shiftCodeSnapshot?: string | null;
      shiftNameSnapshot?: string | null;
    },
  ): Promise<OperationWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("expectedStartAt", sql.DateTime2, input.expectedStartAt)
      .input("expectedEndAt", sql.DateTime2, input.expectedEndAt)
      .input("earlyToleranceMinutes", sql.Int, input.earlyToleranceMinutes)
      .input("lateToleranceMinutes", sql.Int, input.lateToleranceMinutes)
      .input("scheduleVersion", sql.Int, input.scheduleVersion)
      .input("scheduleSourceSnapshot", sql.NVarChar(20), input.scheduleSourceSnapshot)
      .input("scheduleTimezoneSnapshot", sql.NVarChar(80), input.scheduleTimezoneSnapshot)
      .input("status", sql.NVarChar(20), input.status)
      .input(
        "operationShiftVersionId",
        sql.UniqueIdentifier,
        input.operationShiftVersionId === undefined ? null : input.operationShiftVersionId,
      )
      .input("shiftCodeSnapshot", sql.NVarChar(80), input.shiftCodeSnapshot ?? null)
      .input("shiftNameSnapshot", sql.NVarChar(200), input.shiftNameSnapshot ?? null)
      .input(
        "updateShiftSnapshots",
        sql.Bit,
        input.operationShiftVersionId !== undefined ||
          input.shiftCodeSnapshot !== undefined ||
          input.shiftNameSnapshot !== undefined
          ? 1
          : 0,
      )
      .query(`
        UPDATE operation_workdays
        SET expected_start_at = @expectedStartAt,
            expected_end_at = @expectedEndAt,
            early_tolerance_minutes = @earlyToleranceMinutes,
            late_tolerance_minutes = @lateToleranceMinutes,
            schedule_version = @scheduleVersion,
            schedule_source_snapshot = @scheduleSourceSnapshot,
            schedule_timezone_snapshot = @scheduleTimezoneSnapshot,
            status = @status,
            operation_shift_version_id = CASE
              WHEN @updateShiftSnapshots = 1 THEN @operationShiftVersionId
              ELSE operation_shift_version_id
            END,
            shift_code_snapshot = CASE
              WHEN @updateShiftSnapshots = 1 THEN @shiftCodeSnapshot
              ELSE shift_code_snapshot
            END,
            shift_name_snapshot = CASE
              WHEN @updateShiftSnapshots = 1 THEN @shiftNameSnapshot
              ELSE shift_name_snapshot
            END,
            cancellation_reason = CASE WHEN @status = 'ACTIVE' THEN NULL ELSE cancellation_reason END,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND schedule_version <= @scheduleVersion
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async reactivateScheduleCancelledWorkday(
    companyId: string,
    operationWorkdayId: string,
    input: {
      expectedStartAt: Date;
      expectedEndAt: Date | null;
      earlyToleranceMinutes: number;
      lateToleranceMinutes: number;
      scheduleVersion: number;
      scheduleSourceSnapshot: OperationWorkday["scheduleSourceSnapshot"];
      scheduleTimezoneSnapshot: string;
    },
  ): Promise<OperationWorkday | null> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("expectedStartAt", sql.DateTime2, input.expectedStartAt)
      .input("expectedEndAt", sql.DateTime2, input.expectedEndAt)
      .input("earlyToleranceMinutes", sql.Int, input.earlyToleranceMinutes)
      .input("lateToleranceMinutes", sql.Int, input.lateToleranceMinutes)
      .input("scheduleVersion", sql.Int, input.scheduleVersion)
      .input("scheduleSourceSnapshot", sql.NVarChar(20), input.scheduleSourceSnapshot)
      .input("scheduleTimezoneSnapshot", sql.NVarChar(80), input.scheduleTimezoneSnapshot)
      .query(`
        UPDATE operation_workdays
        SET expected_start_at = @expectedStartAt,
            expected_end_at = @expectedEndAt,
            early_tolerance_minutes = @earlyToleranceMinutes,
            late_tolerance_minutes = @lateToleranceMinutes,
            schedule_version = @scheduleVersion,
            schedule_source_snapshot = @scheduleSourceSnapshot,
            schedule_timezone_snapshot = @scheduleTimezoneSnapshot,
            status = 'ACTIVE',
            cancellation_reason = NULL,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND status = 'CANCELLED'
          AND cancellation_reason = 'SCHEDULE'
          AND schedule_version <= @scheduleVersion
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  /**
   * Restores workdays cancelled as a direct consequence of operation cancel
   * (cancellation_reason = OPERATION). Skips workdays that already have attendance.
   */
  async reactivateOperationCancelledWorkday(
    companyId: string,
    operationWorkdayId: string,
    transaction?: sql.Transaction,
  ): Promise<OperationWorkday | null> {
    const result = await requestFrom(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        UPDATE operation_workdays
        SET status = N'ACTIVE',
            cancellation_reason = NULL,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND status = N'CANCELLED'
          AND cancellation_reason = N'OPERATION'
          AND NOT EXISTS (
            SELECT 1
            FROM employee_workdays ew
            INNER JOIN attendance_records ar
              ON ar.employee_workday_id = ew.id
             AND ar.company_id = ew.company_id
            WHERE ew.company_id = @companyId
              AND ew.operation_workday_id = @operationWorkdayId
          )
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async listOperationCancelledByOperation(
    companyId: string,
    operationId: string,
    transaction?: sql.Transaction,
  ): Promise<OperationWorkday[]> {
    const result = await requestFrom(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .query(`
        SELECT ow.*
        FROM operation_workdays ow
        WHERE ow.company_id = @companyId
          AND ow.operation_id = @operationId
          AND ow.status = N'CANCELLED'
          AND ow.cancellation_reason = N'OPERATION'
      `);

    return result.recordset.map((row) =>
      mapOperationWorkdayRow(row as Record<string, unknown>),
    );
  },

  async cancelWorkday(
    companyId: string,
    operationWorkdayId: string,
    reason: OperationWorkdayCancellationReason,
  ): Promise<OperationWorkday> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("reason", sql.NVarChar(20), reason)
      .query(`
        UPDATE operation_workdays
        SET status = 'CANCELLED',
            cancellation_reason = @reason,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND status <> 'CANCELLED'
      `);

    if (!result.recordset[0]) {
      const existing = await this.findById(companyId, operationWorkdayId);
      if (!existing) {
        throw new Error("OPERATION_WORKDAY_NOT_FOUND");
      }
      return existing;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async cancelWorkdayInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
    reason: OperationWorkdayCancellationReason,
  ): Promise<OperationWorkday> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("reason", sql.NVarChar(20), reason)
      .query(`
        UPDATE operation_workdays
        SET status = 'CANCELLED',
            cancellation_reason = @reason,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND status <> 'CANCELLED'
      `);

    if (!result.recordset[0]) {
      const existing = await this.findByIdInTransaction(
        companyId,
        transaction,
        operationWorkdayId,
      );
      if (!existing) {
        throw new Error("OPERATION_WORKDAY_NOT_FOUND");
      }
      return existing;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  /**
   * Restores workdays cancelled by a shift date exception (cancellation_reason = EXCEPTION).
   */
  async reactivateExceptionCancelledWorkday(
    companyId: string,
    operationWorkdayId: string,
    input: {
      expectedStartAt: Date;
      expectedEndAt: Date | null;
      earlyToleranceMinutes: number;
      lateToleranceMinutes: number;
      scheduleVersion: number;
      scheduleSourceSnapshot: OperationWorkday["scheduleSourceSnapshot"];
      scheduleTimezoneSnapshot: string;
      operationShiftVersionId: string;
      shiftCodeSnapshot: string;
      shiftNameSnapshot: string;
    },
    transaction?: sql.Transaction,
  ): Promise<OperationWorkday | null> {
    const request = transaction
      ? new sql.Request(transaction)
      : getPool().request();
    const result = await request
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("expectedStartAt", sql.DateTime2, input.expectedStartAt)
      .input("expectedEndAt", sql.DateTime2, input.expectedEndAt)
      .input("earlyToleranceMinutes", sql.Int, input.earlyToleranceMinutes)
      .input("lateToleranceMinutes", sql.Int, input.lateToleranceMinutes)
      .input("scheduleVersion", sql.Int, input.scheduleVersion)
      .input("scheduleSourceSnapshot", sql.NVarChar(20), input.scheduleSourceSnapshot)
      .input("scheduleTimezoneSnapshot", sql.NVarChar(80), input.scheduleTimezoneSnapshot)
      .input("operationShiftVersionId", sql.UniqueIdentifier, input.operationShiftVersionId)
      .input("shiftCodeSnapshot", sql.NVarChar(80), input.shiftCodeSnapshot)
      .input("shiftNameSnapshot", sql.NVarChar(200), input.shiftNameSnapshot)
      .query(`
        UPDATE operation_workdays
        SET expected_start_at = @expectedStartAt,
            expected_end_at = @expectedEndAt,
            early_tolerance_minutes = @earlyToleranceMinutes,
            late_tolerance_minutes = @lateToleranceMinutes,
            schedule_version = @scheduleVersion,
            schedule_source_snapshot = @scheduleSourceSnapshot,
            schedule_timezone_snapshot = @scheduleTimezoneSnapshot,
            operation_shift_version_id = @operationShiftVersionId,
            shift_code_snapshot = @shiftCodeSnapshot,
            shift_name_snapshot = @shiftNameSnapshot,
            status = 'ACTIVE',
            cancellation_reason = NULL,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND status = 'CANCELLED'
          AND cancellation_reason = 'EXCEPTION'
          AND expected_start_at > SYSUTCDATETIME()
          AND NOT EXISTS (
            SELECT 1
            FROM employee_workdays ew
            INNER JOIN attendance_records ar
              ON ar.employee_workday_id = ew.id
             AND ar.company_id = ew.company_id
            WHERE ew.company_id = @companyId
              AND ew.operation_workday_id = @operationWorkdayId
          )
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  async updateMultiShiftSnapshotInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
    input: {
      expectedStartAt: Date;
      expectedEndAt: Date | null;
      earlyToleranceMinutes: number;
      lateToleranceMinutes: number;
      scheduleVersion: number;
      scheduleSourceSnapshot: OperationWorkday["scheduleSourceSnapshot"];
      scheduleTimezoneSnapshot: string;
      operationShiftVersionId: string;
      shiftCodeSnapshot: string;
      shiftNameSnapshot: string;
      status: OperationWorkday["status"];
    },
  ): Promise<OperationWorkday | null> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("expectedStartAt", sql.DateTime2, input.expectedStartAt)
      .input("expectedEndAt", sql.DateTime2, input.expectedEndAt)
      .input("earlyToleranceMinutes", sql.Int, input.earlyToleranceMinutes)
      .input("lateToleranceMinutes", sql.Int, input.lateToleranceMinutes)
      .input("scheduleVersion", sql.Int, input.scheduleVersion)
      .input("scheduleSourceSnapshot", sql.NVarChar(20), input.scheduleSourceSnapshot)
      .input("scheduleTimezoneSnapshot", sql.NVarChar(80), input.scheduleTimezoneSnapshot)
      .input("operationShiftVersionId", sql.UniqueIdentifier, input.operationShiftVersionId)
      .input("shiftCodeSnapshot", sql.NVarChar(80), input.shiftCodeSnapshot)
      .input("shiftNameSnapshot", sql.NVarChar(200), input.shiftNameSnapshot)
      .input("status", sql.NVarChar(20), input.status)
      .query(`
        UPDATE operation_workdays
        SET expected_start_at = @expectedStartAt,
            expected_end_at = @expectedEndAt,
            early_tolerance_minutes = @earlyToleranceMinutes,
            late_tolerance_minutes = @lateToleranceMinutes,
            schedule_version = @scheduleVersion,
            schedule_source_snapshot = @scheduleSourceSnapshot,
            schedule_timezone_snapshot = @scheduleTimezoneSnapshot,
            operation_shift_version_id = @operationShiftVersionId,
            shift_code_snapshot = @shiftCodeSnapshot,
            shift_name_snapshot = @shiftNameSnapshot,
            status = @status,
            cancellation_reason = CASE WHEN @status = 'ACTIVE' THEN NULL ELSE cancellation_reason END,
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.*
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND schedule_version <= @scheduleVersion
      `);

    if (!result.recordset[0]) {
      return null;
    }

    return mapOperationWorkdayRow(result.recordset[0] as Record<string, unknown>);
  },

  /**
   * ACTIVE workdays with no production attendance (VALID or PENDING_REVIEW, not simulated).
   * ONE_TIME cancel uses this list, including a shift that already started.
   * JUSTIFIED expectations do not exclude the row; the cancel transaction decides them.
   */
  async listActiveWithoutAttendanceByOperation(
    companyId: string,
    operationId: string,
  ): Promise<OperationWorkday[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .query(`
        SELECT ow.*
        FROM operation_workdays ow
        WHERE ow.company_id = @companyId
          AND ow.operation_id = @operationId
          AND ow.status = 'ACTIVE'
          AND NOT ${productionAttendanceExistsForOperationWorkdaySql("ow.id", "ow.company_id")}
      `);

    return result.recordset.map((row) =>
      mapOperationWorkdayRow(row as Record<string, unknown>),
    );
  },

  async classifyOneTimeWorkdayForCancelInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
  ): Promise<{
    status: string;
    hasProductionAttendance: boolean;
    hasJustifiedExpectation: boolean;
  } | null> {
    await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT ew.id
        FROM employee_workdays ew WITH (UPDLOCK, HOLDLOCK)
        WHERE ew.company_id = @companyId
          AND ew.operation_workday_id = @operationWorkdayId
      `);

    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        SELECT
          ow.status,
          CASE
            WHEN ${productionAttendanceExistsForOperationWorkdaySql("ow.id", "ow.company_id")}
              THEN 1 ELSE 0
          END AS has_production_attendance,
          CASE
            WHEN ${justifiedExpectationExistsForOperationWorkdaySql("ow.id", "ow.company_id")}
              THEN 1 ELSE 0
          END AS has_justified
        FROM operation_workdays ow WITH (UPDLOCK, HOLDLOCK)
        WHERE ow.company_id = @companyId
          AND ow.id = @operationWorkdayId
      `);

    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    return {
      status: String(row.status),
      hasProductionAttendance: Number(row.has_production_attendance) === 1,
      hasJustifiedExpectation: Number(row.has_justified) === 1,
    };
  },

  /**
   * Cancels an ACTIVE workday only when it still has no production attendance
   * and no JUSTIFIED expectation. Returns false when the UPDATE matches nothing.
   */
  async cancelActiveWorkdayWithoutProductionAttendanceOrJustifiedInTransaction(
    companyId: string,
    transaction: sql.Transaction,
    operationWorkdayId: string,
  ): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .query(`
        UPDATE operation_workdays
        SET status = N'CANCELLED',
            cancellation_reason = N'OPERATION',
            updated_at = SYSUTCDATETIME()
        OUTPUT INSERTED.id
        WHERE company_id = @companyId
          AND id = @operationWorkdayId
          AND status = N'ACTIVE'
          AND NOT ${productionAttendanceExistsForOperationWorkdaySql(
            "operation_workdays.id",
            "operation_workdays.company_id",
          )}
          AND NOT ${justifiedExpectationExistsForOperationWorkdaySql(
            "operation_workdays.id",
            "operation_workdays.company_id",
          )}
      `);

    return Boolean(result.recordset[0]);
  },

  async listFutureMutableByOperation(
    companyId: string,
    operationId: string,
    referenceAt: Date,
  ): Promise<OperationWorkday[]> {
    const pool = getPool();
    const result = await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("referenceAt", sql.DateTime2, referenceAt)
      .query(`
        SELECT ow.*
        FROM operation_workdays ow
        WHERE ow.company_id = @companyId
          AND ow.operation_id = @operationId
          AND ow.expected_start_at > @referenceAt
          AND ow.status = 'ACTIVE'
          AND NOT EXISTS (
            SELECT 1
            FROM employee_workdays ew
            INNER JOIN attendance_records ar
              ON ar.employee_workday_id = ew.id
             AND ar.company_id = ew.company_id
            WHERE ew.company_id = ow.company_id
              AND ew.operation_workday_id = ow.id
          )
      `);

    return result.recordset.map((row) =>
      mapOperationWorkdayRow(row as Record<string, unknown>),
    );
  },

  async listPaginated(
    companyId: string,
    operationId: string,
    input: {
      page: number;
      limit: number;
      dateFrom?: string;
      dateTo?: string;
      status?: OperationWorkday["status"];
    },
  ): Promise<{ items: OperationWorkday[]; total: number }> {
    const pool = getPool();
    const offset = (input.page - 1) * input.limit;
    const filters: string[] = [
      "company_id = @companyId",
      "operation_id = @operationId",
    ];
    if (input.dateFrom) {
      filters.push("work_date >= @dateFrom");
    }
    if (input.dateTo) {
      filters.push("work_date <= @dateTo");
    }
    if (input.status) {
      filters.push("status = @status");
    }
    const whereClause = filters.join(" AND ");

    const countRequest = pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId);
    if (input.dateFrom) {
      countRequest.input("dateFrom", sql.Date, input.dateFrom);
    }
    if (input.dateTo) {
      countRequest.input("dateTo", sql.Date, input.dateTo);
    }
    if (input.status) {
      countRequest.input("status", sql.NVarChar(20), input.status);
    }
    const countResult = await countRequest.query(`
      SELECT COUNT(*) AS total
      FROM operation_workdays
      WHERE ${whereClause}
    `);

    const listRequest = pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("offset", sql.Int, offset)
      .input("limit", sql.Int, input.limit);
    if (input.dateFrom) {
      listRequest.input("dateFrom", sql.Date, input.dateFrom);
    }
    if (input.dateTo) {
      listRequest.input("dateTo", sql.Date, input.dateTo);
    }
    if (input.status) {
      listRequest.input("status", sql.NVarChar(20), input.status);
    }
    const listResult = await listRequest.query(`
      SELECT *
      FROM operation_workdays
      WHERE ${whereClause}
      ORDER BY work_date ASC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    return {
      total: Number(countResult.recordset[0]?.total ?? 0),
      items: listResult.recordset.map((row) =>
        mapOperationWorkdayRow(row as Record<string, unknown>),
      ),
    };
  },

  isDuplicateKeyError,
};
