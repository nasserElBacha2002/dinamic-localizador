import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import sql from "mssql";
import {
  assertSafeIntegrationDatabaseTarget,
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { apiRequest, signTestToken, startTestServer } from "../../test-helpers/http-test";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import { getPool } from "../../database/connection";
import { createPlatformCompanyFixture } from "../../test-helpers/platform-company-fixture";
import { deleteCompanyCascade } from "../../test-helpers/integration-cleanup";
import { userRepository } from "../../repositories/identity/user.repository";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import { employeeRepository } from "../../repositories/employees/employee.repository";
import { absenceTypeRepository } from "../../repositories/absence/absence-type.repository";
import { hashPassword } from "../../utils/password";
import { uniqueIntegrationPhone } from "../../test-helpers/integration-phone";
import { insertOperationalLocationFixture } from "../../test-helpers/operational-location-fixture";
import { operationAssignmentService } from "../../services/operations/operation-assignment.service";
import { workTeamService } from "../../services/work-teams/work-team.service";
import { companySettingsRepository } from "../../repositories/companies/company-settings.repository";
import { manualAttendanceService } from "../../services/attendance/manual-attendance.service";
import { AUDIT_FIELD_NAMES } from "./omit-audit";

const uniqueSuffix = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const assertAuditFieldsAbsent = (row: Record<string, unknown>, label: string) => {
  for (const field of AUDIT_FIELD_NAMES) {
    assert.equal(field in row, false, `${label}: unexpected ${field}`);
  }
};

/**
 * createPlatformCompanyFixture only creates the company and owner *invitation* metadata.
 * HTTP tests must attach a separate ACTIVE membership user for Bearer auth.
 */
describeDatabaseIntegration("lean list DTO HTTP integration (DIN-596)", () => {
  const createdCompanyIds: string[] = [];
  const createdUserIds: string[] = [];
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  let companyId = "";
  let operatorUserId = "";
  let operatorEmail = "";
  let employeeId = "";
  let vacationTypeId = "";
  let operationId = "";
  let workTeamId = "";
  let absenceRequestId = "";
  let operationWorkDate = "";
  let seededAssignmentId = "";
  let operationStart: Date = new Date();
  let operationEnd: Date = new Date();

  before(async () => {
    setupUnitTestEnv();
    assertSafeIntegrationDatabaseTarget();
    await setupDatabaseIntegration();

    const { app } = await import("../../app");
    const server = await startTestServer(app);
    baseUrl = server.baseUrl;
    closeServer = server.close;

    const suffix = uniqueSuffix();
    const fixture = await createPlatformCompanyFixture({
      name: `Lean DTO HTTP ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: {
        name: "Invitation Owner",
        email: `lean-dto-invite-${suffix}@integration.test`,
      },
    });
    companyId = fixture.data.company.id;
    createdCompanyIds.push(companyId);

    const passwordHash = await hashPassword("integration-test-password");
    operatorEmail = `lean-dto-operator-${suffix}@integration.test`;
    const operator = await userRepository.create({
      name: "Lean Operator",
      email: operatorEmail,
      passwordHash,
      role: "ADMIN",
    });
    operatorUserId = operator.id;
    createdUserIds.push(operator.id);

    await userCompanyMembershipRepository.create({
      userId: operator.id,
      companyId,
      role: "OWNER",
      status: "ACTIVE",
    });

    const employee = await employeeRepository.create(companyId, {
      name: "Lean Balance Emp",
      phoneNumber: uniqueIntegrationPhone(),
      employeeType: "fijo",
      documentNumber: null,
      categoryId: null,
    });
    employeeId = employee.id;
    const types = await absenceTypeRepository.listAll(companyId, true);
    const vacation = types.find((row) => row.code === "VACATION");
    assert.ok(vacation);
    vacationTypeId = vacation.id;

    const serviceId = await insertOperationalLocationFixture({
      companyId,
      name: "Lean DTO Svc",
      latitude: -34.6037,
      longitude: -58.3816,
    });
    // Align with manual-attendance fixtures: in-window times so CHECK_IN/CHECK_OUT are accepted.
    operationStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
    operationEnd = new Date(operationStart.getTime() + 4 * 60 * 60 * 1000);
    const start = operationStart;
    const end = operationEnd;
    operationWorkDate = start.toISOString().slice(0, 10);
    const opInsert = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("serviceId", sql.UniqueIdentifier, serviceId)
      .input("scheduledStart", sql.DateTime2, start)
      .input("scheduledEnd", sql.DateTime2, end)
      .query(`
        DECLARE @inserted TABLE (id UNIQUEIDENTIFIER);
        INSERT INTO scheduled_operations (
          company_id, service_id, scheduled_start, scheduled_end,
          early_tolerance_minutes, late_tolerance_minutes, status, operation_kind
        )
        OUTPUT INSERTED.id INTO @inserted (id)
        VALUES (@companyId, @serviceId, @scheduledStart, @scheduledEnd, 60, 90, N'SCHEDULED', N'ONE_TIME');
        SELECT id FROM @inserted;
      `);
    operationId = String(opInsert.recordset[0].id);

    const assignment = await operationAssignmentService.assignEmployee(
      companyId,
      operationId,
      employeeId,
      { validFrom: operationWorkDate },
      operatorUserId,
    );
    seededAssignmentId = assignment.id;

    const operationWorkdayInsert = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationId", sql.UniqueIdentifier, operationId)
      .input("scheduledStart", sql.DateTime2, start)
      .input("scheduledEnd", sql.DateTime2, end)
      .query(`
        INSERT INTO operation_workdays (
          company_id, operation_id, work_date, expected_start_at, expected_end_at,
          early_tolerance_minutes, late_tolerance_minutes, schedule_version, status
        )
        OUTPUT INSERTED.id
        VALUES (
          @companyId, @operationId, CAST(@scheduledStart AS DATE),
          @scheduledStart, @scheduledEnd, 60, 90, 1, N'ACTIVE'
        )
      `);
    const operationWorkdayId = String(operationWorkdayInsert.recordset[0].id);

    const employeeWorkdayInsert = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("operationWorkdayId", sql.UniqueIdentifier, operationWorkdayId)
      .input("employeeId", sql.UniqueIdentifier, employeeId)
      .input("assignmentId", sql.UniqueIdentifier, seededAssignmentId)
      .query(`
        INSERT INTO employee_workdays (
          company_id, operation_workday_id, employee_id, operation_assignment_id,
          expectation_status
        )
        OUTPUT INSERTED.id
        VALUES (@companyId, @operationWorkdayId, @employeeId, @assignmentId, N'EXPECTED')
      `);
    const employeeWorkdayId = String(employeeWorkdayInsert.recordset[0].id);

    await companySettingsRepository.update(companyId, {
      allowManualAttendanceCorrections: true,
    });

    await manualAttendanceService.create(companyId, operatorUserId, {
      kind: "CHECK_IN",
      operationId,
      employeeId,
      employeeWorkdayId,
      occurredAt: new Date(start.getTime() + 5 * 60 * 1000).toISOString(),
      reason: "Fixture lean DTO HTTP",
      comment: null,
    });
    await manualAttendanceService.create(companyId, operatorUserId, {
      kind: "CHECK_OUT",
      operationId,
      employeeId,
      employeeWorkdayId,
      occurredAt: new Date(end.getTime() - 10 * 60 * 1000).toISOString(),
      reason: "Fixture lean DTO HTTP",
      comment: null,
    });

    const team = await workTeamService.create(companyId, operatorUserId, {
      name: `Lean DTO Team ${suffix}`,
      description: "HTTP lean DTO",
      employeeIds: [employeeId],
    });
    workTeamId = team.id;
  });

  after(async () => {
    try {
      const pool = getPool();
      for (const id of createdCompanyIds.splice(0)) {
        await deleteCompanyCascade(id);
      }
      for (const userId of createdUserIds.splice(0)) {
        await pool.request().input("userId", sql.UniqueIdentifier, userId).query(`
          DELETE FROM user_company_memberships WHERE user_id = @userId;
          DELETE FROM users WHERE id = @userId;
        `);
      }
    } finally {
      try {
        if (closeServer) {
          await closeServer();
        }
      } finally {
        await teardownDatabaseIntegration();
      }
    }
  });

  const operatorToken = () =>
    signTestToken({ userId: operatorUserId, email: operatorEmail, role: "ADMIN" });

  const companyPath = (suffix: string) => `/api/companies/${companyId}${suffix}`;

  it("C-09 GET modules returns lean JSON through Express", async () => {
    const response = await apiRequest(baseUrl, companyPath("/modules"), { token: operatorToken() });
    assert.equal(response.status, 200);
    const rows = response.body.data as Array<Record<string, unknown>>;
    assert.ok(Array.isArray(rows));
    assert.ok(rows.length >= 1);
    for (const row of rows) {
      assertAuditFieldsAbsent(row, "C-09 HTTP");
      assert.equal(row.companyId, companyId);
      assert.equal(typeof row.moduleKey, "string");
      assert.equal(typeof row.isEnabled, "boolean");
    }
  });

  it("C-13 GET employee-categories returns lean JSON through Express", async () => {
    const response = await apiRequest(baseUrl, companyPath("/employee-categories"), {
      token: operatorToken(),
    });
    assert.equal(response.status, 200);
    const rows = response.body.data as Array<Record<string, unknown>>;
    assert.ok(rows.length >= 1);
    const systemRow = rows.find((row) => row.isSystem === true);
    assert.ok(systemRow);
    assertAuditFieldsAbsent(systemRow, "C-13 HTTP");
    assert.equal(typeof systemRow.name, "string");
    assert.equal(typeof systemRow.normalizedName, "string");
    assert.equal(typeof systemRow.isActive, "boolean");
  });

  it("C-15 clients list is lean and detail/mutation keep audit through Express", async () => {
    const createResponse = await apiRequest(baseUrl, companyPath("/clients"), {
      method: "POST",
      token: operatorToken(),
      body: { name: `Cliente Lean ${uniqueSuffix()}` },
    });
    assert.equal(createResponse.status, 201);
    const created = createResponse.body.data as Record<string, unknown>;
    assert.equal(typeof created.createdAt, "string");
    assert.equal(typeof created.updatedAt, "string");
    const clientId = String(created.id);

    const listResponse = await apiRequest(
      baseUrl,
      `${companyPath("/clients")}?page=1&limit=10&search=${encodeURIComponent(String(created.name))}`,
      { token: operatorToken() },
    );
    assert.equal(listResponse.status, 200);
    const listRows = listResponse.body.data as Array<Record<string, unknown>>;
    const meta = listResponse.body.meta as Record<string, unknown>;
    assert.equal(typeof meta.page, "number");
    assert.equal(typeof meta.limit, "number");
    assert.equal(typeof meta.total, "number");
    assert.equal(typeof meta.totalPages, "number");
    assert.ok(listRows.length >= 1);
    for (const row of listRows) {
      assertAuditFieldsAbsent(row, "C-15 HTTP list");
      assert.equal(typeof row.id, "string");
      assert.equal(typeof row.name, "string");
      assert.equal(typeof row.isActive, "boolean");
      assert.equal(row.companyId, companyId);
    }

    const detailResponse = await apiRequest(baseUrl, companyPath(`/clients/${clientId}`), {
      token: operatorToken(),
    });
    assert.equal(detailResponse.status, 200);
    const detail = detailResponse.body.data as Record<string, unknown>;
    assert.equal(typeof detail.createdAt, "string");
    assert.equal(typeof detail.updatedAt, "string");
    assert.ok("createdBy" in detail);
    assert.ok("updatedBy" in detail);
  });

  it("C-03 GET default is lean and PATCH accepts expectedVersion from lean DTO", async () => {
    const response = await apiRequest(baseUrl, companyPath("/absence-calendars/default"), {
      token: operatorToken(),
    });
    assert.equal(response.status, 200);
    const calendar = response.body.data as Record<string, unknown>;
    assertAuditFieldsAbsent(calendar, "C-03 HTTP calendar");
    assert.equal(typeof calendar.id, "string");
    assert.equal(typeof calendar.version, "number");
    assert.equal(typeof calendar.timezone, "string");
    const weekdays = calendar.weekdays as Array<Record<string, unknown>>;
    assert.ok(weekdays.length >= 7);
    for (const weekday of weekdays) {
      assertAuditFieldsAbsent(weekday, "C-03 HTTP weekday");
      assert.equal(typeof weekday.dayOfWeek, "number");
      assert.equal(typeof weekday.isWorkingDay, "boolean");
    }

    const patchResponse = await apiRequest(
      baseUrl,
      companyPath(`/absence-calendars/${String(calendar.id)}`),
      {
        method: "PATCH",
        token: operatorToken(),
        body: {
          expectedVersion: calendar.version,
          name: String(calendar.name),
        },
      },
    );
    assert.equal(patchResponse.status, 200);
    const patched = patchResponse.body.data as Record<string, unknown>;
    assert.equal(typeof patched.version, "number");
    assert.equal(typeof patched.createdAt, "string");
  });

  it("C-04 GET absence-types is lean and PATCH keeps audit through Express", async () => {
    const listResponse = await apiRequest(baseUrl, companyPath("/absence-types"), {
      token: operatorToken(),
    });
    assert.equal(listResponse.status, 200);
    const rows = listResponse.body.data as Array<Record<string, unknown>>;
    assert.ok(rows.length >= 1);
    const sample = rows[0]!;
    assertAuditFieldsAbsent(sample, "C-04 HTTP list");
    assert.equal(typeof sample.code, "string");
    assert.equal(typeof sample.name, "string");
    assert.ok("description" in sample);
    assert.ok("deductsBalance" in sample);

    const patchResponse = await apiRequest(baseUrl, companyPath(`/absence-types/${sample.id}`), {
      method: "PATCH",
      token: operatorToken(),
      body: { description: sample.description ?? "Actualizado en test" },
    });
    assert.equal(patchResponse.status, 200);
    const patched = patchResponse.body.data as Record<string, unknown>;
    assert.equal(typeof patched.createdAt, "string");
    assert.equal(typeof patched.updatedAt, "string");
  });

  it("C-12 GET and PUT legacy use service balances (projection pending)", async () => {
    const year = new Date().getFullYear();
    const listResponse = await apiRequest(
      baseUrl,
      companyPath(`/employees/${employeeId}/absence-balances?year=${year}`),
      { token: operatorToken() },
    );
    assert.equal(listResponse.status, 200);
    const rows = listResponse.body.data as Array<Record<string, unknown>>;
    const vacationRow = rows.find(
      (row) =>
        (row.absenceType as Record<string, unknown> | undefined)?.id === vacationTypeId,
    );
    assert.ok(vacationRow, "expected VACATION balance row for seeded absence type");
    const absenceType = vacationRow.absenceType as Record<string, unknown>;
    assert.equal(absenceType.id, vacationTypeId);
    assert.equal(absenceType.code, "VACATION");
    assert.equal(typeof vacationRow.version, "number");

    const putResponse = await apiRequest(
      baseUrl,
      companyPath(`/employees/${employeeId}/absence-balances/${vacationTypeId}`),
      {
        method: "PUT",
        token: operatorToken(),
        body: {
          year,
          totalDays: 10,
          expectedVersion: vacationRow.version as number,
          notes: "lean-dto-http-integration",
        },
      },
    );
    assert.equal(putResponse.status, 200);
    const putBody = putResponse.body.data as Record<string, unknown>;
    const putType = putBody.absenceType as Record<string, unknown>;
    assert.equal(putType.id, vacationTypeId);
    assert.equal(putType.code, "VACATION");
    assert.equal(typeof putBody.version, "number");
  });

  it("C-06 GET operations/:id/employees omits assignment audit timestamps", async () => {
    const response = await apiRequest(baseUrl, companyPath(`/operations/${operationId}/employees`), {
      token: operatorToken(),
    });
    assert.equal(response.status, 200);
    const rows = response.body.data as Array<Record<string, unknown>>;
    assert.ok(rows.length >= 1);
    const row = rows.find((candidate) => candidate.employeeId === employeeId);
    assert.ok(row, "expected assignment for seeded employee");
    assert.equal(row.id, seededAssignmentId);
    assert.equal(typeof row.validFrom, "string");
    assert.ok(row.validFrom.length >= 10);
    assert.ok("validUntil" in row);
    assert.ok("cancelledAt" in row);
    assert.equal(typeof row.lifecycleState, "string");
    assert.equal(typeof row.confirmationStatus, "string");
    assert.ok("confirmedAt" in row);
    assert.ok("unavailableAt" in row);
    assert.equal("createdAt" in row, false);
    assert.equal("assignedAt" in row, false);
  });

  it("C-07 GET work-teams/:id is lean and PATCH mutation keeps audit", async () => {
    const getResponse = await apiRequest(baseUrl, companyPath(`/work-teams/${workTeamId}`), {
      token: operatorToken(),
    });
    assert.equal(getResponse.status, 200);
    const team = getResponse.body.data as Record<string, unknown>;
    assert.equal(typeof team.updatedAt, "string");
    assert.equal(typeof team.assignmentVersion, "number");
    assert.equal("createdAt" in team, false);
    assert.equal("normalizedName" in team, false);
    const members = team.members as Array<Record<string, unknown>>;
    assert.ok(members.length >= 1);
    const member = members.find((row) => row.employeeId === employeeId);
    assert.ok(member, "expected seeded employee in work team members");
    assert.equal("createdAt" in member, false);
    const memberEmployee = member.employee as Record<string, unknown> | undefined;
    assert.ok(memberEmployee);
    assert.equal(memberEmployee.id, employeeId);
    assert.equal(typeof memberEmployee.name, "string");

    const patchResponse = await apiRequest(baseUrl, companyPath(`/work-teams/${workTeamId}`), {
      method: "PATCH",
      token: operatorToken(),
      body: { description: "Actualizado en test HTTP lean" },
    });
    assert.equal(patchResponse.status, 200);
    const patched = patchResponse.body.data as Record<string, unknown>;
    assert.equal(typeof patched.createdAt, "string");
    assert.equal(typeof patched.updatedAt, "string");
  });

  it("C-02 GET attendance-summary returns lean employees and meta only", async () => {
    const response = await apiRequest(
      baseUrl,
      `${companyPath(`/operations/${operationId}/attendance-summary`)}?page=1&limit=10&workDate=${operationWorkDate}`,
      { token: operatorToken() },
    );
    assert.equal(response.status, 200);
    const payload = response.body.data as Record<string, unknown>;
    assert.equal("operation" in payload, false);
    assert.equal("summary" in payload, false);
    assert.equal("workDate" in payload, false);
    const employees = payload.employees as Array<Record<string, unknown>>;
    assert.ok(Array.isArray(employees));
    assert.equal(typeof (payload.meta as { page: number }).page, "number");
    const row = employees.find(
      (candidate) => (candidate.employee as { id: string } | undefined)?.id === employeeId,
    );
    assert.ok(row, "expected attendance-summary row for seeded employee");
    assert.equal(row.assignmentId, seededAssignmentId);
    assert.equal(typeof row.confirmationStatus, "string");
    assert.ok("confirmedAt" in row);
    assert.ok("unavailableAt" in row);
    assert.ok("absenceBadges" in row);
    const attendance = row.attendance as Record<string, unknown>;
    assert.ok(attendance, "expected manual attendance fixture on summary row");
    assert.equal("receivedLatitude" in attendance, false);
    assert.equal("checkoutLatitude" in attendance, false);
    assert.equal(typeof attendance.receivedAt, "string");
    assert.equal(typeof attendance.checkoutAt, "string");
    assert.equal(attendance.arrivalSource, "MANUAL");
    assert.equal(attendance.checkoutSource, "MANUAL");
    assert.equal(typeof attendance.validationStatus, "string");
    assert.ok("reviewedAt" in attendance);
    assert.equal(typeof attendance.punctualityStatus, "string");
    assert.ok("checkoutStatus" in attendance);
  });

  it("C-14 absence-requests list is lean and detail keeps full contract", async () => {
    const futureStart = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const futureEnd = new Date(futureStart.getTime() + 2 * 24 * 60 * 60 * 1000);
    const toDate = (value: Date) => value.toISOString().slice(0, 10);
    const createResponse = await apiRequest(baseUrl, companyPath("/absence-requests"), {
      method: "POST",
      token: operatorToken(),
      body: {
        employeeId,
        absenceTypeId: vacationTypeId,
        startDate: toDate(futureStart),
        endDate: toDate(futureEnd),
        reason: "Integración lean DTO",
        requestedVia: "ADMIN",
      },
    });
    assert.equal(createResponse.status, 201);
    absenceRequestId = String((createResponse.body.data as { id: string }).id);

    const listResponse = await apiRequest(
      baseUrl,
      `${companyPath("/absence-requests")}?page=1&limit=20&employeeId=${employeeId}`,
      { token: operatorToken() },
    );
    assert.equal(listResponse.status, 200);
    const listRow = (listResponse.body.data as Array<Record<string, unknown>>).find(
      (row) => row.id === absenceRequestId,
    );
    assert.ok(listRow);
    assert.equal(typeof listRow.createdAt, "string");
    assert.equal(
      (listRow.absenceType as { code: string }).code,
      "VACATION",
    );
    assert.equal("reason" in listRow, false);
    assert.equal(typeof listRow.affectedOperationsCount, "number");

    const detailResponse = await apiRequest(
      baseUrl,
      companyPath(`/absence-requests/${absenceRequestId}`),
      { token: operatorToken() },
    );
    assert.equal(detailResponse.status, 200);
    const detail = detailResponse.body.data as Record<string, unknown>;
    assert.equal(typeof detail.reason, "string");
    assert.equal(typeof detail.updatedAt, "string");
    assert.equal(typeof detail.affectedOperationsCount, "number");
    assert.ok(Array.isArray(detail.events));
  });
});