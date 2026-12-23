import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import sql from "mssql";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { apiRequest, signTestToken, startTestServer } from "../test-helpers/http-test";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";
import { getPool } from "../database/connection";
import { createPlatformCompanyFixture } from "../test-helpers/platform-company-fixture";
import { deleteCompanyCascade } from "../test-helpers/integration-cleanup";
import { userRepository } from "../repositories/identity/user.repository";
import { userCompanyMembershipRepository } from "../repositories/companies/user-company-membership.repository";
import { hashPassword } from "../utils/password";

const uniqueSuffix = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

describeDatabaseIntegration("statistics HTTP API", () => {
  const createdCompanyIds: string[] = [];
  const createdUserIds: string[] = [];
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  let companyId = "";
  let ownerUserId = "";
  let ownerEmail = "";
  let operatorUserId = "";
  let operatorEmail = "";

  before(async () => {
    setupUnitTestEnv();
    await setupDatabaseIntegration();

    const { app } = await import("../app");
    const server = await startTestServer(app);
    baseUrl = server.baseUrl;
    closeServer = server.close;

    const suffix = uniqueSuffix();
    const company = await createPlatformCompanyFixture({
      name: `Stats HTTP ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `stats-http-owner-${suffix}@integration.test` },
    });
    companyId = company.data.company.id;
    createdCompanyIds.push(companyId);

    const passwordHash = await hashPassword("integration-test-password");
    ownerEmail = `stats-http-owner2-${suffix}@integration.test`;
    operatorEmail = `stats-http-operator-${suffix}@integration.test`;

    const owner = await userRepository.create({
      name: "Owner",
      email: ownerEmail,
      passwordHash,
      role: "ADMIN",
    });
    const operator = await userRepository.create({
      name: "Operator",
      email: operatorEmail,
      passwordHash,
      role: "ADMIN",
    });
    createdUserIds.push(owner.id, operator.id);
    ownerUserId = owner.id;
    operatorUserId = operator.id;

    await userCompanyMembershipRepository.create({
      userId: owner.id,
      companyId,
      role: "OWNER",
      status: "ACTIVE",
    });
    await userCompanyMembershipRepository.create({
      userId: operator.id,
      companyId,
      role: "OPERATOR",
      status: "ACTIVE",
    });
  });

  after(async () => {
    if (closeServer) {
      await closeServer();
    }
    for (const id of createdCompanyIds.splice(0)) {
      await deleteCompanyCascade(id);
    }
    for (const userId of createdUserIds.splice(0)) {
      await getPool()
        .request()
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          DELETE FROM user_company_memberships WHERE user_id = @userId;
          DELETE FROM users WHERE id = @userId;
        `);
    }
    await teardownDatabaseIntegration();
  });

  const ownerToken = () =>
    signTestToken({ userId: ownerUserId, email: ownerEmail, role: "ADMIN" });
  const operatorToken = () =>
    signTestToken({ userId: operatorUserId, email: operatorEmail, role: "ADMIN" });

  const rankingsPath = () =>
    `/api/companies/${companyId}/statistics/attendance/general-rankings`;
  const summaryPath = () => `/api/companies/${companyId}/statistics/attendance/summary`;

  it("returns general rankings for reports:read (OWNER)", async () => {
    const response = await apiRequest(baseUrl, rankingsPath(), { token: ownerToken() });
    assert.equal(response.status, 200);
    const data = response.body.data as Record<string, unknown>;
    assert.ok("attentionEmployees" in data);
    assert.ok("lateEmployees" in data);
    assert.ok("lowCoverageOperations" in data);
    assert.ok("incidentServices" in data);
    const sample = data.attentionEmployees as { data: unknown[]; meta: { total: number } } | null;
    assert.ok(sample === null || (Array.isArray(sample.data) && typeof sample.meta.total === "number"));
  });

  it("denies general rankings without reports:read", async () => {
    const response = await apiRequest(baseUrl, rankingsPath(), { token: operatorToken() });
    assert.equal(response.status, 403);
  });

  it("omits previousPeriod from attendance summary payload", async () => {
    const response = await apiRequest(baseUrl, summaryPath(), { token: ownerToken() });
    assert.equal(response.status, 200);
    const data = response.body.data as Record<string, unknown>;
    assert.equal("previousPeriod" in data, false);
    assert.ok("comparison" in data);
    assert.ok("actionExceptions" in data);
  });
});