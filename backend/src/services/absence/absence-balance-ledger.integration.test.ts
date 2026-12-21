import assert from "node:assert/strict";
import { resolveIntegrationPlatformAdminEmail } from "../../test-helpers/integration-platform-admin";
import { after, before, it } from "node:test";
import sql from "mssql";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import { getPool } from "../../database/connection";
import { createPlatformCompanyFixture } from "../../test-helpers/platform-company-fixture";
import { absenceTypeRepository } from "../../repositories/absence/absence-type.repository";
import { employeeRepository } from "../../repositories/employees/employee.repository";
import { AppError } from "../../errors/app-error";
import { getTodayAbsenceDateIso } from "../../utils/absence-date";
import { addDaysToDateIso } from "../../utils/workdays/recurring-workday-instant";
import { absenceBalanceLedgerService } from "./absence-balance-ledger.service";
import { absenceRequestService } from "./absence-request.service";
import { absenceReviewService } from "./absence-review.service";

const COMPANY_TZ = "America/Argentina/Buenos_Aires";

const uniqueCompanyName = (): string =>
  `Balance Ledger ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const uniquePhone = (): string => `+54911${Date.now().toString().slice(-8)}`;

/** Calendar date at least `minDaysAhead` from company "today" (avoids ABSENCE_START_IN_PAST). */
const futureAbsenceDateIso = (minDaysAhead = 14): string =>
  addDaysToDateIso(getTodayAbsenceDateIso(COMPANY_TZ), minDaysAhead);

const absenceBalanceYear = (startDateIso: string): number =>
  Number.parseInt(startDateIso.slice(0, 4), 10);

describeDatabaseIntegration("absence balance ledger phase 3", () => {
  const createdCompanyIds: string[] = [];
  let actorUserId = "";

  before(async () => {
    setupUnitTestEnv();
    await setupDatabaseIntegration();
  });

  after(async () => {
    const { deleteCompanyCascade } = await import("../../test-helpers/integration-cleanup");
    for (const companyId of createdCompanyIds) {
      await deleteCompanyCascade(companyId);
    }
    await teardownDatabaseIntegration();
  });

  const seed = async () => {
    const { userRepository } = await import("../../repositories/identity/user.repository");
    const admin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(admin);
    actorUserId = admin.id;
    const created = await createPlatformCompanyFixture({
      name: uniqueCompanyName(),
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: {
        name: "Ledger Owner",
        email: `ledger-owner-${Date.now()}@integration.test`,
      },
    });
    const companyId = created.data.company.id;
    createdCompanyIds.push(companyId);
    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        UPDATE company_settings SET absence_balance_ledger_enabled = 1 WHERE company_id = @companyId
      `);
    return companyId;
  };

  it("reserves on create and consumes on approve", async () => {
    const companyId = await seed();
    const types = await absenceTypeRepository.listAll(companyId, true);
    const vacation = types.find((type) => type.code === "VACATION");
    assert.ok(vacation);

    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .query(`
        UPDATE absence_types SET requires_approval = 1 WHERE company_id = @companyId AND id = @typeId
      `);

    const employee = await employeeRepository.create(companyId, {
      name: "Ledger Emp",
      phoneNumber: uniquePhone(),
      employeeType: "fijo",
      documentNumber: null,
      categoryId: null,
    });

    const startDate = futureAbsenceDateIso(14);
    const balanceYear = absenceBalanceYear(startDate);

    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .input("balanceYear", sql.Int, balanceYear)
      .query(`
        MERGE employee_absence_balances AS t
        USING (SELECT @companyId AS company_id, @employeeId AS employee_id, @typeId AS absence_type_id, @balanceYear AS year) AS s
        ON t.company_id = s.company_id AND t.employee_id = s.employee_id AND t.absence_type_id = s.absence_type_id AND t.year = s.year
        WHEN MATCHED THEN UPDATE SET
          total_days = 10, granted_days = 10, reserved_days = 0, consumed_days = 0, available_days = 10, version = 1
        WHEN NOT MATCHED THEN INSERT (
          company_id, employee_id, absence_type_id, year, total_days, notes,
          granted_days, reserved_days, consumed_days, available_days, version
        ) VALUES (@companyId, @employeeId, @typeId, @balanceYear, 10, NULL, 10, 0, 0, 10, 1);
      `);
    const endDate = addDaysToDateIso(startDate, 2);
    const created = await absenceRequestService.createFromAdmin(
      companyId,
      {
        employeeId: employee.id,
        absenceTypeId: vacation.id,
        startDate,
        endDate,
        startPeriod: "FULL_DAY",
        endPeriod: "FULL_DAY",
        reason: "Ledger reserve test",
      },
      actorUserId,
    );
    assert.equal(created.status, "PENDING");

    const reserved = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .input("balanceYear", sql.Int, balanceYear)
      .query(`
        SELECT reserved_days, available_days, consumed_days
        FROM employee_absence_balances
        WHERE company_id = @companyId AND employee_id = @employeeId AND absence_type_id = @typeId AND year = @balanceYear
      `);
    assert.equal(Number(reserved.recordset[0].reserved_days), created.totalDays);
    assert.equal(Number(reserved.recordset[0].available_days), 10 - created.totalDays);

    await absenceReviewService.approve(companyId, created.id, actorUserId);

    const after = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .input("balanceYear", sql.Int, balanceYear)
      .query(`
        SELECT reserved_days, available_days, consumed_days
        FROM employee_absence_balances
        WHERE company_id = @companyId AND employee_id = @employeeId AND absence_type_id = @typeId AND year = @balanceYear
      `);
    assert.equal(Number(after.recordset[0].reserved_days), 0);
    assert.equal(Number(after.recordset[0].consumed_days), created.totalDays);
    assert.equal(Number(after.recordset[0].available_days), 10 - created.totalDays);

    // Idempotent re-approve path should not double-consume via ledger key.
    const movements = await absenceBalanceLedgerService.listMovements(
      companyId,
      employee.id,
      vacation.id,
      { year: balanceYear, page: 1, limit: 50 },
    );
    const consumes = movements.data.filter((row) => row.movementType === "CONSUME");
    assert.equal(consumes.length, 1);
  });

  it("rejects concurrent insufficient reserve", async () => {
    const companyId = await seed();
    const types = await absenceTypeRepository.listAll(companyId, true);
    const vacation = types.find((type) => type.code === "VACATION");
    assert.ok(vacation);
    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .query(`
        UPDATE absence_types SET requires_approval = 1 WHERE company_id = @companyId AND id = @typeId
      `);

    const employee = await employeeRepository.create(companyId, {
      name: "Tight Balance",
      phoneNumber: uniquePhone(),
      employeeType: "fijo",
      documentNumber: null,
      categoryId: null,
    });

    const tightStartDate = futureAbsenceDateIso(14);
    const tightBalanceYear = absenceBalanceYear(tightStartDate);

    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .input("balanceYear", sql.Int, tightBalanceYear)
      .query(`
        MERGE employee_absence_balances AS t
        USING (SELECT @companyId AS company_id, @employeeId AS employee_id, @typeId AS absence_type_id, @balanceYear AS year) AS s
        ON t.company_id = s.company_id AND t.employee_id = s.employee_id AND t.absence_type_id = s.absence_type_id AND t.year = s.year
        WHEN MATCHED THEN UPDATE SET
          total_days = 2, granted_days = 2, reserved_days = 0, consumed_days = 0, available_days = 2, version = 1
        WHEN NOT MATCHED THEN INSERT (
          company_id, employee_id, absence_type_id, year, total_days, notes,
          granted_days, reserved_days, consumed_days, available_days, version
        ) VALUES (@companyId, @employeeId, @typeId, @balanceYear, 2, NULL, 2, 0, 0, 2, 1);
      `);

    await absenceRequestService.createFromAdmin(
      companyId,
      {
        employeeId: employee.id,
        absenceTypeId: vacation.id,
        startDate: tightStartDate,
        endDate: addDaysToDateIso(tightStartDate, 1),
        startPeriod: "FULL_DAY",
        endPeriod: "FULL_DAY",
        reason: "First claim",
      },
      actorUserId,
    );

    await assert.rejects(
      () =>
        absenceRequestService.createFromAdmin(
          companyId,
          {
            employeeId: employee.id,
            absenceTypeId: vacation.id,
            startDate: futureAbsenceDateIso(21),
            endDate: addDaysToDateIso(futureAbsenceDateIso(21), 1),
            startPeriod: "FULL_DAY",
            endPeriod: "FULL_DAY",
            reason: "Second claim over budget",
          },
          actorUserId,
        ),
      (error: unknown) =>
        error instanceof AppError && error.code === "INSUFFICIENT_ABSENCE_BALANCE",
    );
  });

  it("adjusts reservation when NEEDS_INFO edit reduces days", async () => {
    const companyId = await seed();
    const rangeStart = futureAbsenceDateIso(14);
    const rangeEnd = addDaysToDateIso(rangeStart, 2);
    const balanceYear = Number(rangeStart.slice(0, 4));
    const types = await absenceTypeRepository.listAll(companyId, true);
    const vacation = types.find((type) => type.code === "VACATION");
    assert.ok(vacation);
    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .query(`
        UPDATE absence_types SET requires_approval = 1 WHERE company_id = @companyId AND id = @typeId
      `);

    const employee = await employeeRepository.create(companyId, {
      name: "Needs Info Edit",
      phoneNumber: uniquePhone(),
      employeeType: "fijo",
      documentNumber: null,
      categoryId: null,
    });

    await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .input("balanceYear", sql.Int, balanceYear)
      .query(`
        MERGE employee_absence_balances AS t
        USING (SELECT @companyId AS company_id, @employeeId AS employee_id, @typeId AS absence_type_id, @balanceYear AS year) AS s
        ON t.company_id = s.company_id AND t.employee_id = s.employee_id AND t.absence_type_id = s.absence_type_id AND t.year = s.year
        WHEN MATCHED THEN UPDATE SET
          total_days = 10, granted_days = 10, reserved_days = 0, consumed_days = 0, available_days = 10, version = 1
        WHEN NOT MATCHED THEN INSERT (
          company_id, employee_id, absence_type_id, year, total_days, notes,
          granted_days, reserved_days, consumed_days, available_days, version
        ) VALUES (@companyId, @employeeId, @typeId, @balanceYear, 10, NULL, 10, 0, 0, 10, 1);
      `);

    const created = await absenceRequestService.createFromAdmin(
      companyId,
      {
        employeeId: employee.id,
        absenceTypeId: vacation.id,
        startDate: rangeStart,
        endDate: rangeEnd,
        startPeriod: "FULL_DAY",
        endPeriod: "FULL_DAY",
        reason: "Three days pending",
      },
      actorUserId,
    );
    assert.equal(created.status, "PENDING");

    await absenceReviewService.needsInfo(companyId, created.id, actorUserId, {
      comment: "Ajustá fechas",
    });

    const before = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .input("balanceYear", sql.Int, balanceYear)
      .query(`
        SELECT reserved_days, available_days
        FROM employee_absence_balances
        WHERE company_id = @companyId AND employee_id = @employeeId AND absence_type_id = @typeId AND year = @balanceYear
      `);
    assert.equal(Number(before.recordset[0].reserved_days), created.totalDays);

    await absenceRequestService.updateNeedsInfo(
      companyId,
      created.id,
      {
        startDate: rangeStart,
        endDate: rangeStart,
        startPeriod: "FULL_DAY",
        endPeriod: "FULL_DAY",
        reason: "Only one day",
      },
      actorUserId,
    );

    const after = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("typeId", sql.UniqueIdentifier, vacation.id)
      .input("balanceYear", sql.Int, balanceYear)
      .query(`
        SELECT reserved_days, available_days
        FROM employee_absence_balances
        WHERE company_id = @companyId AND employee_id = @employeeId AND absence_type_id = @typeId AND year = @balanceYear
      `);
    assert.equal(Number(after.recordset[0].reserved_days), 1);
    assert.equal(Number(after.recordset[0].available_days), 9);
  });
});
