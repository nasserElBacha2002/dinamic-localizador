import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sql from "mssql";
import { afterEach, describe, it, mock } from "node:test";
import { setTestPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { operationRepository } from "../../repositories/operations/operation.repository";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import { EFFECTIVE_STATE_SQL } from "../../utils/workdays/employee-workday-statistics-projection";
import { PRODUCTION_ATTENDANCE_MATCH_SQL } from "../../utils/workdays/production-attendance-sql";

const COMPANY_ID = "company-1";
const OPERATION_ID = "operation-1";

const scheduledOperation = {
  id: OPERATION_ID,
  serviceId: "service-1",
  operationKind: "ONE_TIME" as const,
  scheduleMode: "SINGLE" as const,
  scheduledStart: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  scheduledEnd: new Date(Date.now() + 8 * 24 * 60 * 60 * 1000).toISOString(),
  earlyToleranceMinutes: 60,
  lateToleranceMinutes: 15,
  earlyToleranceSource: "COMPANY_DEFAULT" as const,
  lateToleranceSource: "COMPANY_DEFAULT" as const,
  status: "SCHEDULED" as const,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const emptyMaterialization = {
  operationId: OPERATION_ID,
  rangeStart: "",
  rangeEnd: "",
  operationWorkdaysCreated: 0,
  operationWorkdaysUpdated: 0,
  operationWorkdaysCancelled: 1,
  employeeWorkdaysCreated: 0,
  employeeWorkdaysReactivated: 0,
  employeeWorkdaysCancelled: 1,
  unchanged: 0,
};

describe("ONE_TIME cancel closes workdays without attendance", () => {
  const restores: Array<() => void> = [];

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

  const stubCancelDependencies = async () => {
    const { auditService } = await import("../audit.service");
    const { companySettingsRepository } = await import(
      "../../repositories/companies/company-settings.repository"
    );
    const { operationChangeEventRepository } = await import(
      "../../repositories/operations/operation-change-event.repository"
    );
    mock.method(auditService, "log", async () => undefined);
    mock.method(companySettingsRepository, "findByCompanyId", async () => ({
      operationTimezone: "America/Argentina/Buenos_Aires",
    }));
    mock.method(operationChangeEventRepository, "insert", async () => undefined);
  };

  it("cancels active workdays without attendance after a ONE_TIME operation is cancelled", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    await stubCancelDependencies();
    const { operationService } = await import("./operation.service");
    const { recurringWorkdayMaterializationService } = await import(
      "../workdays/recurring-workday-materialization.service"
    );

    let oneTimeReconcileCalls = 0;
    let recurringReconcileCalls = 0;
    mock.method(operationRepository, "findById", async () => scheduledOperation);
    mock.method(operationRepository, "cancel", async () => ({
      ...scheduledOperation,
      status: "CANCELLED" as const,
    }));
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileActiveWorkdaysForCancelledOneTimeOperation",
      async () => {
        oneTimeReconcileCalls += 1;
        return emptyMaterialization;
      },
    );
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileFutureWorkdaysForCancelledOperation",
      async () => {
        recurringReconcileCalls += 1;
        return emptyMaterialization;
      },
    );

    const result = await operationService.cancel(COMPANY_ID, OPERATION_ID, "user-1");

    assert.equal(result.status, "CANCELLED");
    assert.equal(oneTimeReconcileCalls, 1);
    assert.equal(recurringReconcileCalls, 0);
  });

  it("keeps RECURRING cancellation on future workdays only", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    await stubCancelDependencies();
    const { operationService } = await import("./operation.service");
    const { recurringWorkdayMaterializationService } = await import(
      "../workdays/recurring-workday-materialization.service"
    );

    let oneTimeReconcileCalls = 0;
    let recurringReconcileCalls = 0;
    mock.method(operationRepository, "findById", async () => ({
      ...scheduledOperation,
      operationKind: "RECURRING" as const,
      scheduledStart: null,
      scheduledEnd: null,
    }));
    mock.method(operationRepository, "cancel", async () => ({
      ...scheduledOperation,
      operationKind: "RECURRING" as const,
      status: "CANCELLED" as const,
    }));
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileActiveWorkdaysForCancelledOneTimeOperation",
      async () => {
        oneTimeReconcileCalls += 1;
        return emptyMaterialization;
      },
    );
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileFutureWorkdaysForCancelledOperation",
      async () => {
        recurringReconcileCalls += 1;
        return emptyMaterialization;
      },
    );

    await operationService.cancel(COMPANY_ID, OPERATION_ID, "user-1");
    assert.equal(recurringReconcileCalls, 1);
    assert.equal(oneTimeReconcileCalls, 0);
  });

  it("does not report cancel success when workday reconciliation fails", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    await stubCancelDependencies();
    const { operationService } = await import("./operation.service");
    const { recurringWorkdayMaterializationService } = await import(
      "../workdays/recurring-workday-materialization.service"
    );

    mock.method(operationRepository, "findById", async () => scheduledOperation);
    mock.method(operationRepository, "cancel", async () => ({
      ...scheduledOperation,
      status: "CANCELLED" as const,
    }));
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileActiveWorkdaysForCancelledOneTimeOperation",
      async () => {
        throw new Error("workday update failed");
      },
    );

    await assert.rejects(
      () => operationService.cancel(COMPANY_ID, OPERATION_ID, "user-1"),
      (error: unknown) =>
        error instanceof AppError && error.code === "RECURRING_WORKDAY_SYNC_FAILED",
    );
  });

  it("retries workday reconciliation when the ONE_TIME operation is already cancelled", async () => {
    setupUnitTestEnv();
    const { operationService } = await import("./operation.service");
    const { recurringWorkdayMaterializationService } = await import(
      "../workdays/recurring-workday-materialization.service"
    );

    let oneTimeReconcileCalls = 0;
    mock.method(operationRepository, "findById", async () => ({
      ...scheduledOperation,
      status: "CANCELLED" as const,
    }));
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileActiveWorkdaysForCancelledOneTimeOperation",
      async () => {
        oneTimeReconcileCalls += 1;
        return emptyMaterialization;
      },
    );

    const result = await operationService.cancel(COMPANY_ID, OPERATION_ID, "user-1");
    assert.equal(result.status, "CANCELLED");
    assert.equal(oneTimeReconcileCalls, 1);
  });

  it("does not reconcile workdays when the operation cannot be cancelled", async () => {
    setupUnitTestEnv();
    const { operationService } = await import("./operation.service");
    const { recurringWorkdayMaterializationService } = await import(
      "../workdays/recurring-workday-materialization.service"
    );

    let oneTimeReconcileCalls = 0;
    mock.method(operationRepository, "findById", async () => ({
      ...scheduledOperation,
      status: "COMPLETED" as const,
    }));
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileActiveWorkdaysForCancelledOneTimeOperation",
      async () => {
        oneTimeReconcileCalls += 1;
        return emptyMaterialization;
      },
    );

    await assert.rejects(
      () => operationService.cancel(COMPANY_ID, OPERATION_ID, "user-1"),
      (error: unknown) =>
        error instanceof AppError && error.code === "INVALID_OPERATION_STATUS_TRANSITION",
    );
    assert.equal(oneTimeReconcileCalls, 0);
  });

  it("restores ONE_TIME workdays on reactivation", async () => {
    setupUnitTestEnv();
    useFakeTransaction();
    const { operationService } = await import("./operation.service");
    const { auditService } = await import("../audit.service");
    const { companySettingsRepository } = await import(
      "../../repositories/companies/company-settings.repository"
    );
    const { operationChangeEventRepository } = await import(
      "../../repositories/operations/operation-change-event.repository"
    );
    const { recurringWorkdayMaterializationService } = await import(
      "../workdays/recurring-workday-materialization.service"
    );

    let restoreCalls = 0;
    let restoreSawTransaction = false;
    let horizonCalls = 0;
    mock.method(operationRepository, "findById", async () => ({
      ...scheduledOperation,
      status: "CANCELLED" as const,
    }));
    mock.method(operationRepository, "reactivateFromCancelled", async () => scheduledOperation);
    mock.method(auditService, "log", async () => undefined);
    mock.method(companySettingsRepository, "findByCompanyId", async () => ({
      operationTimezone: "America/Argentina/Buenos_Aires",
    }));
    mock.method(operationChangeEventRepository, "insert", async () => undefined);
    mock.method(
      recurringWorkdayMaterializationService,
      "restoreOperationCancelledWorkdays",
      async (_companyId, _operationId, transaction) => {
        restoreCalls += 1;
        restoreSawTransaction = Boolean(transaction);
        return emptyMaterialization;
      },
    );
    mock.method(
      recurringWorkdayMaterializationService,
      "reconcileWorkdaysForReactivatedOperation",
      async () => {
        horizonCalls += 1;
        return emptyMaterialization;
      },
    );

    const result = await operationService.reactivate(COMPANY_ID, OPERATION_ID, "user-1");
    assert.equal(result.status, "SCHEDULED");
    assert.equal(restoreCalls, 1);
    assert.equal(restoreSawTransaction, true);
    assert.equal(horizonCalls, 0);
  });

  it("rolls back ONE_TIME reactivation when workday restore fails", async () => {
    setupUnitTestEnv();
    setTestPool({ connected: true } as sql.ConnectionPool);
    const OriginalTransaction = sql.Transaction;
    let commitCalls = 0;
    let rollbackCalls = 0;
    class FakeTransaction {
      async begin(): Promise<void> {
        return undefined;
      }
      async commit(): Promise<void> {
        commitCalls += 1;
      }
      async rollback(): Promise<void> {
        rollbackCalls += 1;
      }
    }
    (sql as { Transaction: typeof sql.Transaction }).Transaction =
      FakeTransaction as unknown as typeof sql.Transaction;
    restores.push(() => {
      (sql as { Transaction: typeof sql.Transaction }).Transaction = OriginalTransaction;
    });

    const { operationService } = await import("./operation.service");
    const { auditService } = await import("../audit.service");
    const { companySettingsRepository } = await import(
      "../../repositories/companies/company-settings.repository"
    );
    const { operationChangeEventRepository } = await import(
      "../../repositories/operations/operation-change-event.repository"
    );
    const { recurringWorkdayMaterializationService } = await import(
      "../workdays/recurring-workday-materialization.service"
    );

    mock.method(operationRepository, "findById", async () => ({
      ...scheduledOperation,
      status: "CANCELLED" as const,
    }));
    mock.method(operationRepository, "reactivateFromCancelled", async () => scheduledOperation);
    mock.method(auditService, "log", async () => undefined);
    mock.method(companySettingsRepository, "findByCompanyId", async () => ({
      operationTimezone: "America/Argentina/Buenos_Aires",
    }));
    mock.method(operationChangeEventRepository, "insert", async () => undefined);
    mock.method(
      recurringWorkdayMaterializationService,
      "restoreOperationCancelledWorkdays",
      async () => {
        throw new Error("restore failed");
      },
    );

    await assert.rejects(
      () => operationService.reactivate(COMPANY_ID, OPERATION_ID, "user-1"),
      (error: unknown) => error instanceof Error && error.message === "restore failed",
    );
    assert.equal(commitCalls, 0);
    assert.equal(rollbackCalls, 1);
  });
});

describe("cancelled ONE_TIME workdays leave attendance reports", () => {
  it("daily report keeps only active operation workdays with a non-cancelled expectation", () => {
    const source = readFileSync(
      join(process.cwd(), "src/services/reports/daily-attendance-report-aggregator.service.ts"),
      "utf8",
    );
    assert.match(source, /ow\.status = N'ACTIVE'/);
    assert.match(source, /ew\.expectation_status <> N'CANCELLED'/);
  });

  it("statistics treat a cancelled expectation as cancelled and drop it from scheduled counts", () => {
    assert.match(EFFECTIVE_STATE_SQL, /expectation_status = N'CANCELLED' THEN N'CANCELLED'/);
    const statistics = readFileSync(
      join(process.cwd(), "src/repositories/statistics.repository.ts"),
      "utf8",
    );
    assert.match(
      statistics,
      /SUM\(CASE WHEN effective_state <> N'CANCELLED' THEN 1 ELSE 0 END\) AS scheduled_workdays/,
    );
  });

  it("ONE_TIME cancellation selects active workdays without production attendance", () => {
    const source = readFileSync(
      join(process.cwd(), "src/repositories/operations/operation-workday.repository.ts"),
      "utf8",
    );
    const oneTimeStart = source.indexOf("async listActiveWithoutAttendanceByOperation");
    const nextStart = source.indexOf("async classifyOneTimeWorkdayForCancelInTransaction");
    const oneTimeSlice = source.slice(oneTimeStart, nextStart);
    assert.match(oneTimeSlice, /ow\.status = 'ACTIVE'/);
    assert.match(oneTimeSlice, /productionAttendanceExistsForOperationWorkdaySql/);
    assert.equal(oneTimeSlice.includes("expected_start_at"), false);

    const updateStart = source.indexOf(
      "async cancelActiveWorkdayWithoutProductionAttendanceOrJustifiedInTransaction",
    );
    const updateSlice = source.slice(updateStart, updateStart + 1200);
    assert.match(updateSlice, /productionAttendanceExistsForOperationWorkdaySql/);
    assert.match(updateSlice, /justifiedExpectationExistsForOperationWorkdaySql/);

    const recurringStart = source.indexOf("async listFutureMutableByOperation");
    const recurringSlice = source.slice(recurringStart, recurringStart + 1100);
    assert.match(recurringSlice, /expected_start_at > @referenceAt/);
    assert.match(recurringSlice, /attendance_records/);
  });

  it("restore ignores simulation and rejected punches the same way cancel does", () => {
    const operationWorkdays = readFileSync(
      join(process.cwd(), "src/repositories/operations/operation-workday.repository.ts"),
      "utf8",
    );
    const employeeWorkdays = readFileSync(
      join(process.cwd(), "src/repositories/workdays/employee-workday.repository.ts"),
      "utf8",
    );
    const workdayStart = operationWorkdays.indexOf("async reactivateOperationCancelledWorkday");
    const workdayEnd = operationWorkdays.indexOf("async listOperationCancelledByOperation");
    const workdaySql = operationWorkdays.slice(workdayStart, workdayEnd);
    assert.match(workdaySql, /productionAttendanceExistsForOperationWorkdaySql/);
    assert.match(workdaySql, /cancellation_reason = N'OPERATION'/);
    assert.equal(workdaySql.includes("FROM attendance_records"), false);

    const expectationStart = employeeWorkdays.indexOf("async reactivateOperationCancelledForWorkday");
    const expectationEnd = employeeWorkdays.indexOf(
      "async cancelExpectedWithoutProductionAttendanceInTransaction",
    );
    const expectationSql = employeeWorkdays.slice(expectationStart, expectationEnd);
    assert.match(expectationSql, /productionAttendanceExistsForEmployeeWorkdaySql/);
    assert.match(expectationSql, /cancellation_reason = N'OPERATION'/);
    assert.equal(expectationSql.includes("FROM attendance_records"), false);
  });

  it("production attendance ignores simulation and rejected punches", () => {
    assert.match(PRODUCTION_ATTENDANCE_MATCH_SQL, /ar\.is_simulation = 0/);
    assert.match(PRODUCTION_ATTENDANCE_MATCH_SQL, /N'VALID'/);
    assert.match(PRODUCTION_ATTENDANCE_MATCH_SQL, /N'PENDING_REVIEW'/);
    assert.equal(PRODUCTION_ATTENDANCE_MATCH_SQL.includes("REJECTED"), false);
  });
});
