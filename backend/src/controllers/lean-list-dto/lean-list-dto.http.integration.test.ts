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
describeDatabaseIntegration("lean list DTO HTTP integration (C-09, C-13, C-15, subfase 3)", () => {
  const createdCompanyIds: string[] = [];
  const createdUserIds: string[] = [];
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  let companyId = "";
  let operatorUserId = "";
  let operatorEmail = "";
  let employeeId = "";
  let vacationTypeId = "";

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
      phoneNumber: uniqueIntegrationPhone(Date.now()),
      employeeType: "fijo",
      documentNumber: null,
      categoryId: null,
    });
    employeeId = employee.id;
    const types = await absenceTypeRepository.listAll(companyId, true);
    const vacation = types.find((row) => row.code === "VACATION");
    assert.ok(vacation);
    vacationTypeId = vacation.id;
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
});