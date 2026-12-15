import assert from "node:assert/strict";
import sql from "mssql";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { setTestPool } from "../../database/connection";
import { companyWorkScheduleRepository } from "../../repositories/companies/company-work-schedule.repository";
import { employeeWorkdayRepository } from "../../repositories/workdays/employee-workday.repository";
import { operationEmployeeRepository } from "../../repositories/operations/operation-employee.repository";
import { operationRepository } from "../../repositories/operations/operation.repository";
import { operationScheduleRepository } from "../../repositories/operations/operation-schedule.repository";
import { operationWorkdayRepository } from "../../repositories/operations/operation-workday.repository";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import { WEEKDAYS } from "../../constants/weekday";
import { getDateIsoInTimezone } from "../../utils/absence-date";
import { addDaysToDateIso } from "../../utils/workdays/recurring-workday-instant";
import type { OperationWorkday } from "../../types/workday";
import { absenceRequestRepository } from "../../repositories/absence/absence-request.repository";
import { employeeWorkdayAbsenceReconciliationService } from "./employee-workday-absence-reconciliation.service";
import { mockCommercialOperationalAccessAllowAll } from "../../test-helpers/mock-commercial-operational-access";

const emptyAbsenceReconciliation = async () => ({
  justified: 0,
  restored: 0,
  relinked: 0,
  unchanged: 0,
  attendanceConflicts: 0,
});

const COMPANY_ID = "company-1";
const OPERATION_ID = "op-1";
const TIMEZONE = "America/Argentina/Buenos_Aires";

const buildWeekdays = (enabledDay: string) =>
  WEEKDAYS.map((dayOfWeek) => ({
    dayOfWeek,
    isEnabled: dayOfWeek === enabledDay,
    startTime: dayOfWeek === enabledDay ? "09:00" : null,
    endTime: dayOfWeek === enabledDay ? "18:00" : null,
  }));

const recurringOperation = {
  id: OPERATION_ID,
  companyId: COMPANY_ID,
  operationKind: "RECURRING",
  scheduleMode: "SINGLE",
  status: "SCHEDULED",
  earlyToleranceMinutes: 15,
  lateToleranceMinutes: 20,
  serviceId: "service-1",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const operationSchedule = {
  id: "os-1",
  companyId: COMPANY_ID,
  operationId: OPERATION_ID,
  scheduleSource: "CUSTOM" as const,
  timezone: TIMEZONE,
  validFrom: "2020-01-01",
  validUntil: null,
  version: 1,
  days: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe("recurringWorkdayMaterializationService orchestration", () => {
  const restores: Array<() => void> = [];

  beforeEach(async () => {
    await mockCommercialOperationalAccessAllowAll();
  });

  afterEach(() => {
    mock.restoreAll();
    setTestPool(null);
    for (const restore of restores.splice(0)) {
      restore();
    }
  });

  const useFakeTransaction = () => {
    setTestPool({ connected: true } as sql.ConnectionPool);
    const OriginalTransaction = sql.Transaction;
    class FakeTransaction {
      async begin(): Promise<void> {
        return undefined;
      }
      async commit(): Promise<void> {
        return undefined;
      }
      async rollback(): Promise<void> {
        return undefined;
      }
    }
    (sql as { Transaction: typeof sql.Transaction }).Transaction =
      FakeTransaction as unknown as typeof sql.Transaction;
    restores.push(() => {
      (sql as { Transaction: typeof sql.Transaction }).Transaction = OriginalTransaction;
    });
  };

  it("creates workdays on first run and reports zero created on second run", async () => {
    setupUnitTestEnv();
    process.env.RECURRING_WORKDAY_HORIZON_DAYS = "2";

    const today = getDateIsoInTimezone(new Date(), TIMEZONE);
    const tomorrow = addDaysToDateIso(today, 1);
    const jsDay = new Date(`${today}T12:00:00.000Z`).getUTCDay();
    const weekdayIndex = jsDay === 0 ? 6 : jsDay - 1;
    const enabledDay = WEEKDAYS[weekdayIndex]!;

    const storedWorkdays = new Map<string, OperationWorkday>();
    let insertCount = 0;

    mock.method(operationRepository, "findById", async () => recurringOperation);
    mock.method(operationScheduleRepository, "findByOperationId", async () => ({
      ...operationSchedule,
      days: buildWeekdays(enabledDay),
    }));
    mock.method(companyWorkScheduleRepository, "findByCompanyId", async () => null);
    mock.method(operationEmployeeRepository, "listOverlappingForOperationInDateRange", async () => []);
    mock.method(employeeWorkdayRepository, "listByOperationWorkdayIds", async () => []);
    mock.method(employeeWorkdayRepository, "listAttendancePresenceForEmployeeWorkdayIds", async () => new Set());
    mock.method(operationWorkdayRepository, "listByOperationAndDateRange", async () =>
      [...storedWorkdays.values()],
    );
    mock.method(operationWorkdayRepository, "isDuplicateKeyError", () => false);
    mock.method(
      employeeWorkdayAbsenceReconciliationService,
      "reconcileEmployeeWorkdays",
      emptyAbsenceReconciliation,
    );
    mock.method(operationWorkdayRepository, "insert", async (_companyId, payload) => {
      insertCount += 1;
      const created = {
        id: `ow-${insertCount}`,
        companyId: COMPANY_ID,
        operationId: OPERATION_ID,
        workDate: payload.workDate,
        operationShiftId: payload.operationShiftId ?? null,
        operationShiftVersionId: payload.operationShiftVersionId ?? null,
        shiftCodeSnapshot: payload.shiftCodeSnapshot ?? null,
        shiftNameSnapshot: payload.shiftNameSnapshot ?? null,
        expectedStartAt: payload.expectedStartAt.toISOString(),
        expectedEndAt: payload.expectedEndAt.toISOString(),
        earlyToleranceMinutes: payload.earlyToleranceMinutes,
        lateToleranceMinutes: payload.lateToleranceMinutes,
        scheduleVersion: payload.scheduleVersion,
        scheduleSourceSnapshot: payload.scheduleSourceSnapshot,
        scheduleTimezoneSnapshot: payload.scheduleTimezoneSnapshot,
        status: payload.status,
        cancellationReason: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } satisfies OperationWorkday;
      storedWorkdays.set(payload.workDate, created);
      return created;
    });

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );

    const first = await recurringWorkdayMaterializationService.materializeOperationHorizon(
      COMPANY_ID,
      OPERATION_ID,
    );
    assert.ok(first.operationWorkdaysCreated >= 1);

    const second = await recurringWorkdayMaterializationService.materializeOperationHorizon(
      COMPANY_ID,
      OPERATION_ID,
    );
    assert.equal(second.operationWorkdaysCreated, 0);
    assert.equal(second.employeeWorkdaysCreated, 0);
    assert.ok([today, tomorrow].includes(first.rangeStart) || first.rangeEnd >= today);
  });

  it("updates future workday snapshots from recurring operation tolerance overrides", async () => {
    setupUnitTestEnv();
    process.env.RECURRING_WORKDAY_HORIZON_DAYS = "8";

    const today = getDateIsoInTimezone(new Date(), TIMEZONE);
    const targetWorkDate = addDaysToDateIso(today, 7);
    const jsDay = new Date(`${targetWorkDate}T12:00:00.000Z`).getUTCDay();
    const enabledDay = WEEKDAYS[jsDay === 0 ? 6 : jsDay - 1]!;
    const expectedStartAt = new Date(`${targetWorkDate}T12:00:00.000Z`);
    const existing: OperationWorkday = {
      id: "ow-existing",
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: targetWorkDate,
      expectedStartAt: expectedStartAt.toISOString(),
      expectedEndAt: new Date(expectedStartAt.getTime() + 9 * 60 * 60_000).toISOString(),
      earlyToleranceMinutes: 60,
      lateToleranceMinutes: 90,
      scheduleVersion: 1,
      scheduleSourceSnapshot: "CUSTOM",
      scheduleTimezoneSnapshot: TIMEZONE,
      status: "ACTIVE",
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    let updatedPayload: { earlyToleranceMinutes: number; lateToleranceMinutes: number } | null =
      null;

    mock.method(operationRepository, "findById", async () => ({
      ...recurringOperation,
      earlyToleranceMinutes: 10,
      lateToleranceMinutes: 20,
    }));
    mock.method(operationScheduleRepository, "findByOperationId", async () => ({
      ...operationSchedule,
      days: buildWeekdays(enabledDay),
    }));
    mock.method(companyWorkScheduleRepository, "findByCompanyId", async () => null);
    mock.method(operationWorkdayRepository, "listByOperationAndDateRange", async () => [existing]);
    mock.method(operationWorkdayRepository, "isDuplicateKeyError", () => false);
    mock.method(operationWorkdayRepository, "insert", async (_companyId, payload) => ({
      ...existing,
      id: `ow-${payload.workDate}`,
      workDate: payload.workDate,
      expectedStartAt: payload.expectedStartAt.toISOString(),
      expectedEndAt: payload.expectedEndAt.toISOString(),
      earlyToleranceMinutes: payload.earlyToleranceMinutes,
      lateToleranceMinutes: payload.lateToleranceMinutes,
    }));
    mock.method(operationWorkdayRepository, "updateSnapshot", async (_companyId, _id, payload) => {
      updatedPayload = {
        earlyToleranceMinutes: payload.earlyToleranceMinutes,
        lateToleranceMinutes: payload.lateToleranceMinutes,
      };
      return {
        ...existing,
        expectedStartAt: payload.expectedStartAt.toISOString(),
        expectedEndAt: payload.expectedEndAt.toISOString(),
        earlyToleranceMinutes: payload.earlyToleranceMinutes,
        lateToleranceMinutes: payload.lateToleranceMinutes,
      };
    });
    mock.method(operationEmployeeRepository, "listOverlappingForOperationInDateRange", async () => []);
    mock.method(employeeWorkdayRepository, "listByOperationWorkdayIds", async () => []);
    mock.method(employeeWorkdayRepository, "listAttendancePresenceForEmployeeWorkdayIds", async () => new Set());
    mock.method(
      employeeWorkdayAbsenceReconciliationService,
      "reconcileEmployeeWorkdays",
      emptyAbsenceReconciliation,
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    await recurringWorkdayMaterializationService.materializeOperationHorizon(
      COMPANY_ID,
      OPERATION_ID,
    );

    assert.deepEqual(updatedPayload, {
      earlyToleranceMinutes: 10,
      lateToleranceMinutes: 20,
    });
  });

  it("preserves a future workday snapshot when attendance already exists", async () => {
    setupUnitTestEnv();
    process.env.RECURRING_WORKDAY_HORIZON_DAYS = "7";

    const today = getDateIsoInTimezone(new Date(), TIMEZONE);
    const targetWorkDate = addDaysToDateIso(today, 6);
    const jsDay = new Date(`${targetWorkDate}T12:00:00.000Z`).getUTCDay();
    const enabledDay = WEEKDAYS[jsDay === 0 ? 6 : jsDay - 1]!;
    const expectedStartAt = new Date(`${targetWorkDate}T12:00:00.000Z`);
    const existing: OperationWorkday = {
      id: "ow-with-attendance",
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: targetWorkDate,
      expectedStartAt: expectedStartAt.toISOString(),
      expectedEndAt: new Date(expectedStartAt.getTime() + 9 * 60 * 60_000).toISOString(),
      earlyToleranceMinutes: 60,
      lateToleranceMinutes: 90,
      scheduleVersion: 1,
      scheduleSourceSnapshot: "CUSTOM",
      scheduleTimezoneSnapshot: TIMEZONE,
      status: "ACTIVE",
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const employeeWorkday = {
      id: "ew-with-attendance",
      companyId: COMPANY_ID,
      operationWorkdayId: existing.id,
      employeeId: "emp-1",
      operationAssignmentId: "assign-1",
      expectationStatus: "EXPECTED" as const,
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    let updateCalls = 0;

    mock.method(operationRepository, "findById", async () => ({
      ...recurringOperation,
      earlyToleranceMinutes: 10,
      lateToleranceMinutes: 20,
    }));
    mock.method(operationScheduleRepository, "findByOperationId", async () => ({
      ...operationSchedule,
      days: buildWeekdays(enabledDay),
    }));
    mock.method(companyWorkScheduleRepository, "findByCompanyId", async () => null);
    mock.method(operationWorkdayRepository, "listByOperationAndDateRange", async () => [existing]);
    mock.method(operationWorkdayRepository, "isDuplicateKeyError", () => false);
    mock.method(operationWorkdayRepository, "insert", async (_companyId, payload) => ({
      ...existing,
      id: `ow-${payload.workDate}`,
      workDate: payload.workDate,
      expectedStartAt: payload.expectedStartAt.toISOString(),
      expectedEndAt: payload.expectedEndAt.toISOString(),
      earlyToleranceMinutes: payload.earlyToleranceMinutes,
      lateToleranceMinutes: payload.lateToleranceMinutes,
    }));
    mock.method(operationWorkdayRepository, "updateSnapshot", async () => {
      updateCalls += 1;
      return existing;
    });
    mock.method(operationEmployeeRepository, "listOverlappingForOperationInDateRange", async () => [
      {
        id: "assign-1",
        companyId: COMPANY_ID,
        operationId: OPERATION_ID,
        employeeId: "emp-1",
        validFrom: "2020-01-01",
        validUntil: null,
        cancelledAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    mock.method(employeeWorkdayRepository, "listByOperationWorkdayIds", async () => [
      employeeWorkday,
    ]);
    mock.method(
      employeeWorkdayRepository,
      "listAttendancePresenceForEmployeeWorkdayIds",
      async () => new Set([employeeWorkday.id]),
    );
    mock.method(employeeWorkdayRepository, "isDuplicateKeyError", () => false);
    mock.method(employeeWorkdayRepository, "insert", async (_companyId, payload) => ({
      ...employeeWorkday,
      id: `ew-${payload.operationWorkdayId}`,
      operationWorkdayId: payload.operationWorkdayId,
      employeeId: payload.employeeId,
      operationAssignmentId: payload.operationAssignmentId,
    }));
    mock.method(
      employeeWorkdayAbsenceReconciliationService,
      "reconcileEmployeeWorkdays",
      emptyAbsenceReconciliation,
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    await recurringWorkdayMaterializationService.materializeOperationHorizon(
      COMPANY_ID,
      OPERATION_ID,
    );

    assert.equal(updateCalls, 0);
    assert.equal(existing.earlyToleranceMinutes, 60);
    assert.equal(existing.lateToleranceMinutes, 90);
  });

  it("does not call findByWorkdayAndEmployee for each assignment/workday pair", async () => {
    setupUnitTestEnv();
    process.env.RECURRING_WORKDAY_HORIZON_DAYS = "1";

    const today = getDateIsoInTimezone(new Date(), TIMEZONE);
    const jsDay = new Date(`${today}T12:00:00.000Z`).getUTCDay();
    const enabledDay = WEEKDAYS[jsDay === 0 ? 6 : jsDay - 1]!;

    let findByPairCalls = 0;

    mock.method(operationRepository, "findById", async () => recurringOperation);
    mock.method(operationScheduleRepository, "findByOperationId", async () => ({
      ...operationSchedule,
      days: buildWeekdays(enabledDay),
    }));
    mock.method(companyWorkScheduleRepository, "findByCompanyId", async () => null);
    mock.method(operationWorkdayRepository, "listByOperationAndDateRange", async () => []);
    mock.method(operationWorkdayRepository, "isDuplicateKeyError", () => false);
    mock.method(operationWorkdayRepository, "insert", async (_companyId, payload) => ({
      id: "ow-1",
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: payload.workDate,
      expectedStartAt: payload.expectedStartAt.toISOString(),
      expectedEndAt: payload.expectedEndAt.toISOString(),
      earlyToleranceMinutes: payload.earlyToleranceMinutes,
      lateToleranceMinutes: payload.lateToleranceMinutes,
      scheduleVersion: payload.scheduleVersion,
      scheduleSourceSnapshot: payload.scheduleSourceSnapshot,
      scheduleTimezoneSnapshot: payload.scheduleTimezoneSnapshot,
      status: payload.status,
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    mock.method(operationEmployeeRepository, "listOverlappingForOperationInDateRange", async () => [
      {
        id: "assign-1",
        companyId: COMPANY_ID,
        operationId: OPERATION_ID,
        employeeId: "emp-1",
        validFrom: "2020-01-01",
        validUntil: null,
        cancelledAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    mock.method(employeeWorkdayRepository, "listByOperationWorkdayIds", async () => []);
    mock.method(employeeWorkdayRepository, "listAttendancePresenceForEmployeeWorkdayIds", async () => new Set());
    mock.method(employeeWorkdayRepository, "findByWorkdayAndEmployee", async () => {
      findByPairCalls += 1;
      return null;
    });
    mock.method(employeeWorkdayRepository, "insert", async () => ({
      id: "ew-1",
      companyId: COMPANY_ID,
      operationWorkdayId: "ow-1",
      employeeId: "emp-1",
      operationAssignmentId: "assign-1",
      expectationStatus: "EXPECTED",
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    mock.method(employeeWorkdayRepository, "isDuplicateKeyError", () => false);
    mock.method(
      employeeWorkdayAbsenceReconciliationService,
      "reconcileEmployeeWorkdays",
      emptyAbsenceReconciliation,
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    await recurringWorkdayMaterializationService.materializeOperationHorizon(COMPANY_ID, OPERATION_ID);

    assert.equal(findByPairCalls, 0);
  });

  it("cancels future workdays and expectations when parent operation is cancelled", async () => {
    setupUnitTestEnv();

    const futureWorkday = {
      id: "ow-future",
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: "2099-01-01",
      operationShiftId: null,
      operationShiftVersionId: null,
      shiftCodeSnapshot: null,
      shiftNameSnapshot: null,
      expectedStartAt: "2099-01-01T12:00:00.000Z",
      expectedEndAt: "2099-01-01T21:00:00.000Z",
      earlyToleranceMinutes: 15,
      lateToleranceMinutes: 20,
      scheduleVersion: 1,
      scheduleSourceSnapshot: "CUSTOM",
      scheduleTimezoneSnapshot: TIMEZONE,
      status: "ACTIVE",
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } satisfies OperationWorkday;

    let cancelledWorkdayReason: string | null = null;
    let cancelledEmployeeReason: string | null = null;

    mock.method(operationWorkdayRepository, "listFutureMutableByOperation", async () => [futureWorkday]);
    mock.method(employeeWorkdayRepository, "listByOperationWorkdayIds", async () => [
      {
        id: "ew-1",
        companyId: COMPANY_ID,
        operationWorkdayId: futureWorkday.id,
        employeeId: "emp-1",
        operationAssignmentId: "assign-1",
        expectationStatus: "EXPECTED",
        cancellationReason: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    mock.method(employeeWorkdayRepository, "listAttendancePresenceForEmployeeWorkdayIds", async () => new Set());
    mock.method(operationWorkdayRepository, "cancelWorkday", async (_companyId, _id, reason) => {
      cancelledWorkdayReason = reason;
      return futureWorkday;
    });
    mock.method(employeeWorkdayRepository, "cancelExpectedForWorkday", async (_companyId, _id, reason) => {
      cancelledEmployeeReason = reason;
      return 1;
    });

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );

    const result =
      await recurringWorkdayMaterializationService.reconcileFutureWorkdaysForCancelledOperation(
        COMPANY_ID,
        OPERATION_ID,
      );

    assert.equal(result.operationWorkdaysCancelled, 1);
    assert.equal(result.employeeWorkdaysCancelled, 1);
    assert.equal(cancelledWorkdayReason, "OPERATION");
    assert.equal(cancelledEmployeeReason, "OPERATION");
  });

  it("justifies a newly created employee workday when an approved absence already exists", async () => {
    setupUnitTestEnv();
    process.env.RECURRING_WORKDAY_HORIZON_DAYS = "1";

    const workDate = "2026-08-10";
    const jsDay = new Date(`${workDate}T12:00:00.000Z`).getUTCDay();
    const enabledDay = WEEKDAYS[jsDay === 0 ? 6 : jsDay - 1]!;
    const createdEmployeeWorkdayId = "ew-created";

    mock.method(operationRepository, "findById", async () => recurringOperation);
    mock.method(operationScheduleRepository, "findByOperationId", async () => ({
      ...operationSchedule,
      validFrom: "2020-01-01",
      validUntil: null,
      days: buildWeekdays(enabledDay),
    }));
    mock.method(companyWorkScheduleRepository, "findByCompanyId", async () => null);
    mock.method(operationWorkdayRepository, "listByOperationAndDateRange", async () => []);
    mock.method(operationWorkdayRepository, "isDuplicateKeyError", () => false);
    mock.method(operationWorkdayRepository, "insert", async (_companyId, payload) => ({
      id: "ow-1",
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: payload.workDate,
      expectedStartAt: payload.expectedStartAt.toISOString(),
      expectedEndAt: payload.expectedEndAt.toISOString(),
      earlyToleranceMinutes: payload.earlyToleranceMinutes,
      lateToleranceMinutes: payload.lateToleranceMinutes,
      scheduleVersion: payload.scheduleVersion,
      scheduleSourceSnapshot: payload.scheduleSourceSnapshot,
      scheduleTimezoneSnapshot: payload.scheduleTimezoneSnapshot,
      status: payload.status,
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    mock.method(operationEmployeeRepository, "listOverlappingForOperationInDateRange", async () => [
      {
        id: "assign-1",
        companyId: COMPANY_ID,
        operationId: OPERATION_ID,
        employeeId: "emp-1",
        validFrom: "2020-01-01",
        validUntil: null,
        cancelledAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    mock.method(employeeWorkdayRepository, "listByOperationWorkdayIds", async () => []);
    mock.method(employeeWorkdayRepository, "listAttendancePresenceForEmployeeWorkdayIds", async () => new Set());
    mock.method(employeeWorkdayRepository, "findByWorkdayAndEmployee", async () => null);
    mock.method(employeeWorkdayRepository, "insert", async () => ({
      id: createdEmployeeWorkdayId,
      companyId: COMPANY_ID,
      operationWorkdayId: "ow-1",
      employeeId: "emp-1",
      operationAssignmentId: "assign-1",
      expectationStatus: "EXPECTED",
      absenceRequestId: null,
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    mock.method(employeeWorkdayRepository, "isDuplicateKeyError", () => false);

    let batchJustifyInput: Array<{ employeeWorkdayId: string; absenceRequestId: string }> = [];
    let listWithWorkDatesCalls = 0;
    mock.method(employeeWorkdayRepository, "listWithWorkDatesByEmployeeWorkdayIds", async () => {
      listWithWorkDatesCalls += 1;
      return [
        {
          id: createdEmployeeWorkdayId,
          companyId: COMPANY_ID,
          operationWorkdayId: "ow-1",
          employeeId: "emp-1",
          operationAssignmentId: "assign-1",
          expectationStatus: listWithWorkDatesCalls > 1 ? "JUSTIFIED" : "EXPECTED",
          absenceRequestId: listWithWorkDatesCalls > 1 ? "absence-1" : null,
          cancellationReason: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          workDate,
          expectedStartAt: "2026-08-10T12:00:00.000Z",
          expectedEndAt: "2026-08-10T21:00:00.000Z",
          earlyToleranceMinutes: 15,
          lateToleranceMinutes: 20,
          scheduleTimezone: TIMEZONE,
        },
      ];
    });
    mock.method(absenceRequestRepository, "listApprovedByEmployeesAndDateRange", async () => [
      {
        id: "absence-1",
        employeeId: "emp-1",
        absenceTypeId: "type-1",
        absenceTypeName: "Vacaciones",
        startDate: workDate,
        endDate: workDate,
        startPeriod: "FULL_DAY",
        endPeriod: "FULL_DAY",
        totalDays: 1,
        reason: "Vacaciones",
        status: "APPROVED",
        requestedVia: "ADMIN",
        sourceMessageSid: null,
        reviewedByUserId: "user-1",
        reviewedAt: "2026-07-01T12:00:00.000Z",
        reviewComment: null,
        cancelledAt: null,
        createdAt: "2026-06-20T12:00:00.000Z",
        updatedAt: "2026-07-01T12:00:00.000Z",
      },
    ]);
    mock.method(employeeWorkdayRepository, "batchJustifyExpectations", async (_companyId, deltas) => {
      batchJustifyInput = deltas;
      return { updated: deltas.length, raceConflicts: 0 };
    });
    mock.method(employeeWorkdayRepository, "batchRelinkJustifiedExpectations", async () => 0);
    mock.method(employeeWorkdayRepository, "batchRestoreJustifiedExpectations", async () => 0);

    const originalDate = Date;
    const mockedNow = new originalDate("2026-08-09T15:00:00.000Z");
    // @ts-expect-error test override
    global.Date = class extends originalDate {
      constructor(...args: ConstructorParameters<typeof Date>) {
        if (args.length === 0) {
          super(mockedNow.getTime());
          return;
        }
        super(...args);
      }
      static now() {
        return mockedNow.getTime();
      }
    };

    try {
      const { recurringWorkdayMaterializationService } = await import(
        "./recurring-workday-materialization.service"
      );

      const first = await recurringWorkdayMaterializationService.materializeOperationHorizon(
        COMPANY_ID,
        OPERATION_ID,
      );

      assert.equal(first.absenceReconciliation?.justified, 1);
      assert.equal(batchJustifyInput.length, 1);
      assert.equal(batchJustifyInput[0]?.employeeWorkdayId, createdEmployeeWorkdayId);
      assert.equal(batchJustifyInput[0]?.absenceRequestId, "absence-1");

      const second = await recurringWorkdayMaterializationService.materializeOperationHorizon(
        COMPANY_ID,
        OPERATION_ID,
      );
      assert.equal(second.absenceReconciliation?.justified, 0);
    } finally {
      global.Date = originalDate;
    }
  });

  it("cancels every future mutable workday, including multiple shifts", async () => {
    setupUnitTestEnv();

    const shifts = ["ow-morning", "ow-afternoon"].map((id) => ({
      id,
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: "2099-01-01",
      operationShiftId: id,
      operationShiftVersionId: null,
      shiftCodeSnapshot: null,
      shiftNameSnapshot: null,
      expectedStartAt: "2099-01-01T12:00:00.000Z",
      expectedEndAt: "2099-01-01T21:00:00.000Z",
      earlyToleranceMinutes: 15,
      lateToleranceMinutes: 20,
      scheduleVersion: 1,
      scheduleSourceSnapshot: "CUSTOM" as const,
      scheduleTimezoneSnapshot: TIMEZONE,
      status: "ACTIVE" as const,
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));

    const cancelledIds: string[] = [];
    mock.method(operationWorkdayRepository, "listFutureMutableByOperation", async () => shifts);
    mock.method(employeeWorkdayRepository, "listByOperationWorkdayIds", async () => []);
    mock.method(
      employeeWorkdayRepository,
      "listAttendancePresenceForEmployeeWorkdayIds",
      async () => new Set(),
    );
    mock.method(operationWorkdayRepository, "cancelWorkday", async (_companyId, id) => {
      cancelledIds.push(String(id));
      return shifts[0]!;
    });
    mock.method(employeeWorkdayRepository, "cancelExpectedForWorkday", async () => 1);

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    const result =
      await recurringWorkdayMaterializationService.reconcileFutureWorkdaysForCancelledOperation(
        COMPANY_ID,
        OPERATION_ID,
      );

    assert.deepEqual(cancelledIds, ["ow-morning", "ow-afternoon"]);
    assert.equal(result.operationWorkdaysCancelled, 2);
    assert.equal(result.employeeWorkdaysCancelled, 2);
  });

  it("restores a reactivated ONE_TIME operation without rematerializing a horizon", async () => {
    setupUnitTestEnv();

    const cancelledWorkday = {
      id: "ow-future",
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: "2099-01-01",
      operationShiftId: null,
      operationShiftVersionId: null,
      shiftCodeSnapshot: null,
      shiftNameSnapshot: null,
      expectedStartAt: "2099-01-01T12:00:00.000Z",
      expectedEndAt: "2099-01-01T21:00:00.000Z",
      earlyToleranceMinutes: 15,
      lateToleranceMinutes: 20,
      scheduleVersion: 1,
      scheduleSourceSnapshot: "CUSTOM" as const,
      scheduleTimezoneSnapshot: TIMEZONE,
      status: "CANCELLED" as const,
      cancellationReason: "OPERATION" as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    let employeeRestoreCalls = 0;
    mock.method(operationWorkdayRepository, "listOperationCancelledByOperation", async () => [
      cancelledWorkday,
    ]);
    mock.method(operationWorkdayRepository, "reactivateOperationCancelledWorkday", async () => ({
      ...cancelledWorkday,
      status: "ACTIVE" as const,
      cancellationReason: null,
    }));
    mock.method(employeeWorkdayRepository, "reactivateOperationCancelledForWorkday", async () => {
      employeeRestoreCalls += 1;
      return 1;
    });
    mock.method(operationRepository, "findById", async () => ({
      ...recurringOperation,
      operationKind: "ONE_TIME",
    }));
    let horizonCalls = 0;
    mock.method(
      (await import("./recurring-workday-materialization.service"))
        .recurringWorkdayMaterializationService,
      "materializeOperationHorizon",
      async () => {
        horizonCalls += 1;
        throw new Error("ONE_TIME must not rematerialize a horizon");
      },
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    const result =
      await recurringWorkdayMaterializationService.reconcileWorkdaysForReactivatedOperation(
        COMPANY_ID,
        OPERATION_ID,
      );

    assert.equal(horizonCalls, 0);
    assert.equal(employeeRestoreCalls, 1);
    assert.equal(result.operationWorkdaysCreated, 1);
    assert.equal(result.employeeWorkdaysCreated, 1);
  });

  it("rematerializes the horizon after restoring a reactivated RECURRING operation", async () => {
    setupUnitTestEnv();

    mock.method(operationWorkdayRepository, "listOperationCancelledByOperation", async () => []);
    mock.method(operationRepository, "findById", async () => recurringOperation);
    let horizonCalls = 0;
    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    mock.method(recurringWorkdayMaterializationService, "materializeOperationHorizon", async () => {
      horizonCalls += 1;
      return {
        operationId: OPERATION_ID,
        rangeStart: "2026-08-01",
        rangeEnd: "2026-08-31",
        operationWorkdaysCreated: 3,
        operationWorkdaysUpdated: 0,
        operationWorkdaysCancelled: 0,
        employeeWorkdaysCreated: 4,
        employeeWorkdaysReactivated: 0,
        employeeWorkdaysCancelled: 0,
        unchanged: 0,
      };
    });

    const result =
      await recurringWorkdayMaterializationService.reconcileWorkdaysForReactivatedOperation(
        COMPANY_ID,
        OPERATION_ID,
      );

    assert.equal(horizonCalls, 1);
    assert.equal(result.operationWorkdaysCreated, 3);
    assert.equal(result.employeeWorkdaysCreated, 4);
  });

  it("cancels each active ONE_TIME shift separately and repairs dangling expectations", async () => {
    setupUnitTestEnv();
    useFakeTransaction();

    const shifts = ["ow-started", "ow-later"].map((id) => ({
      id,
      companyId: COMPANY_ID,
      operationId: OPERATION_ID,
      workDate: "2099-01-01",
      operationShiftId: id,
      operationShiftVersionId: null,
      shiftCodeSnapshot: null,
      shiftNameSnapshot: null,
      expectedStartAt: id === "ow-started" ? "2020-01-01T12:00:00.000Z" : "2099-01-01T12:00:00.000Z",
      expectedEndAt: "2099-01-01T21:00:00.000Z",
      earlyToleranceMinutes: 15,
      lateToleranceMinutes: 20,
      scheduleVersion: 1,
      scheduleSourceSnapshot: "CUSTOM" as const,
      scheduleTimezoneSnapshot: TIMEZONE,
      status: "ACTIVE" as const,
      cancellationReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));

    const cancelledIds: string[] = [];
    mock.method(
      employeeWorkdayRepository,
      "cancelDanglingExpectedOnOperationCancelledWorkdaysInTransaction",
      async () => 1,
    );
    mock.method(
      operationWorkdayRepository,
      "listActiveWithoutAttendanceByOperation",
      async () => shifts,
    );
    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    mock.method(
      recurringWorkdayMaterializationService,
      "cancelOneTimeActiveWorkday",
      async (_companyId, id) => {
        cancelledIds.push(String(id));
        return { workdayCancelled: true, expectationsCancelled: 1 };
      },
    );

    const result =
      await recurringWorkdayMaterializationService.reconcileActiveWorkdaysForCancelledOneTimeOperation(
        COMPANY_ID,
        OPERATION_ID,
      );

    assert.deepEqual(cancelledIds, ["ow-started", "ow-later"]);
    assert.equal(result.operationWorkdaysCancelled, 2);
    assert.equal(result.employeeWorkdaysCancelled, 3);
  });

  it("keeps a JUSTIFIED workday active and cancels only the EXPECTED sibling", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    let workdayCancelCalls = 0;
    let expectedCancelCalls = 0;
    mock.method(
      operationWorkdayRepository,
      "classifyOneTimeWorkdayForCancelInTransaction",
      async () => ({
        status: "ACTIVE",
        hasProductionAttendance: false,
        hasJustifiedExpectation: true,
      }),
    );
    mock.method(
      operationWorkdayRepository,
      "cancelActiveWorkdayWithoutProductionAttendanceOrJustifiedInTransaction",
      async () => {
        workdayCancelCalls += 1;
        return true;
      },
    );
    mock.method(
      employeeWorkdayRepository,
      "cancelExpectedWithoutProductionAttendanceInTransaction",
      async () => {
        expectedCancelCalls += 1;
        return 1;
      },
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    const outcome = await recurringWorkdayMaterializationService.cancelOneTimeActiveWorkday(
      COMPANY_ID,
      "ow-1",
    );

    assert.equal(outcome.workdayCancelled, false);
    assert.equal(outcome.expectationsCancelled, 1);
    assert.equal(workdayCancelCalls, 0);
    assert.equal(expectedCancelCalls, 1);
  });

  it("does not cancel a workday or its expectations when production attendance is present", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    let workdayCancelCalls = 0;
    let expectedCancelCalls = 0;
    mock.method(
      operationWorkdayRepository,
      "classifyOneTimeWorkdayForCancelInTransaction",
      async () => ({
        status: "ACTIVE",
        hasProductionAttendance: true,
        hasJustifiedExpectation: false,
      }),
    );
    mock.method(
      operationWorkdayRepository,
      "cancelActiveWorkdayWithoutProductionAttendanceOrJustifiedInTransaction",
      async () => {
        workdayCancelCalls += 1;
        return true;
      },
    );
    mock.method(
      employeeWorkdayRepository,
      "cancelExpectedWithoutProductionAttendanceInTransaction",
      async () => {
        expectedCancelCalls += 1;
        return 1;
      },
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    const outcome = await recurringWorkdayMaterializationService.cancelOneTimeActiveWorkday(
      COMPANY_ID,
      "ow-1",
    );

    assert.deepEqual(outcome, { workdayCancelled: false, expectationsCancelled: 0 });
    assert.equal(workdayCancelCalls, 0);
    assert.equal(expectedCancelCalls, 0);
  });

  it("does not cancel expectations when the workday update matches no row", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    let expectedCancelCalls = 0;
    mock.method(
      operationWorkdayRepository,
      "classifyOneTimeWorkdayForCancelInTransaction",
      async () => ({
        status: "ACTIVE",
        hasProductionAttendance: false,
        hasJustifiedExpectation: false,
      }),
    );
    mock.method(
      operationWorkdayRepository,
      "cancelActiveWorkdayWithoutProductionAttendanceOrJustifiedInTransaction",
      async () => false,
    );
    mock.method(
      employeeWorkdayRepository,
      "cancelExpectedWithoutProductionAttendanceInTransaction",
      async () => {
        expectedCancelCalls += 1;
        return 1;
      },
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    const outcome = await recurringWorkdayMaterializationService.cancelOneTimeActiveWorkday(
      COMPANY_ID,
      "ow-1",
    );

    assert.deepEqual(outcome, { workdayCancelled: false, expectationsCancelled: 0 });
    assert.equal(expectedCancelCalls, 0);
  });

  it("cancels the workday and EXPECTED rows when there is no production attendance or JUSTIFIED", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    mock.method(
      operationWorkdayRepository,
      "classifyOneTimeWorkdayForCancelInTransaction",
      async () => ({
        status: "ACTIVE",
        hasProductionAttendance: false,
        hasJustifiedExpectation: false,
      }),
    );
    mock.method(
      operationWorkdayRepository,
      "cancelActiveWorkdayWithoutProductionAttendanceOrJustifiedInTransaction",
      async () => true,
    );
    mock.method(
      employeeWorkdayRepository,
      "cancelExpectedWithoutProductionAttendanceInTransaction",
      async () => 2,
    );

    const { recurringWorkdayMaterializationService } = await import(
      "./recurring-workday-materialization.service"
    );
    const outcome = await recurringWorkdayMaterializationService.cancelOneTimeActiveWorkday(
      COMPANY_ID,
      "ow-1",
    );

    assert.deepEqual(outcome, { workdayCancelled: true, expectationsCancelled: 2 });
  });
});
