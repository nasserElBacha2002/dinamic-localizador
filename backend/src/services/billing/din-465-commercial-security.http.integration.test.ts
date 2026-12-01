/**
 * DIN-465 R3 — reduced commercial security matrix (HTTP + SQL, no mocks on authorization boundary).
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import sql from "mssql";
import { getPool } from "../../database/connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { apiRequest, signTestToken, startTestServer } from "../../test-helpers/http-test";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import { createPlatformCompanyFixture } from "../../test-helpers/platform-company-fixture";
import {
  createIntegrationFixtureTracker,
  sweepFixtureCompaniesByPrefix,
} from "../../test-helpers/integration-cleanup";
import { hashPassword } from "../../utils/password";
import { userRepository } from "../../repositories/identity/user.repository";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import { billingCatalogService } from "./billing-catalog.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { billingNegotiatedContractService } from "./billing-negotiated-contract.service";

describeDatabaseIntegration("DIN-465 commercial security HTTP", () => {
  const fixtures = createIntegrationFixtureTracker();
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  let companyAId = "";
  let companyBId = "";
  let companyAdminUserId = "";
  let subscriptionBId = "";
  let platformAdminToken = "";

  before(async () => {
    setupUnitTestEnv();
    await setupDatabaseIntegration();
    const { app } = await import("../../app");
    const server = await startTestServer(app);
    baseUrl = server.baseUrl;
    closeServer = server.close;

    const suffix = `${Date.now()}`;
    const companyA = await createPlatformCompanyFixture({
      name: `Comm sec A ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner A", email: `comm-sec-a-${suffix}@test.local` },
    });
    const companyB = await createPlatformCompanyFixture({
      name: `Comm sec B ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner B", email: `comm-sec-b-${suffix}@test.local` },
    });
    companyAId = companyA.data.company.id;
    companyBId = companyB.data.company.id;
    fixtures.trackCompany(companyAId);
    fixtures.trackCompany(companyBId);

    const passwordHash = await hashPassword("integration-test-password");
    const adminEmail = `comm-sec-admin-${suffix}@test.local`;
    const admin = await userRepository.create({
      name: "Company Admin",
      email: adminEmail,
      passwordHash,
      role: "ADMIN",
    });
    companyAdminUserId = admin.id;
    await userCompanyMembershipRepository.create({
      userId: admin.id,
      companyId: companyAId,
      role: "ADMIN",
      status: "ACTIVE",
    });

    const plan = await billingCatalogService.createPlan({
      planCode: `SEC_${suffix}`,
      displayName: "Security plan",
      planKind: "CUSTOM",
    });
    const subB = await billingSubscriptionService.createAdminSubscription({
      companyId: companyBId,
      billingPlanId: plan.id,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      initialTerms: {
        agreedAmount: "400.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 10,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });
    subscriptionBId = subB.id;

    const { resolveIntegrationPlatformAdminEmail } = await import("../../test-helpers/integration-platform-admin");
    const platformAdmin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(platformAdmin?.isPlatformAdmin);
    platformAdminToken = signTestToken({
      userId: platformAdmin.id,
      email: platformAdmin.email,
      role: "ADMIN",
    });
  });

  after(async () => {
    try {
      if (closeServer) {
        await closeServer();
      }
    } finally {
      try {
        await fixtures.cleanup();
      } finally {
        try {
          await sweepFixtureCompaniesByPrefix();
        } finally {
          await teardownDatabaseIntegration();
        }
      }
    }
  });

  const companyAdminToken = () =>
    signTestToken({
      userId: companyAdminUserId,
      email: "admin@test",
      role: "ADMIN",
    });

  it("denies company admin listing another tenant commercial contracts", async () => {
    const before = await billingNegotiatedContractService.getCompanyCommercialContracts(companyBId, new Date());
    const response = await apiRequest(baseUrl, `/api/platform/billing/companies/${companyBId}/contracts`, {
      token: companyAdminToken(),
    });
    assert.equal(response.status, 403);
    const after = await billingNegotiatedContractService.getCompanyCommercialContracts(companyBId, new Date());
    assert.equal(after.currentTerms?.agreedAmount, before.currentTerms?.agreedAmount);
  });

  it("denies company admin modifying another tenant contractual terms", async () => {
    const termsBefore = await getPool()
      .request()
      .input("subId", sql.UniqueIdentifier, subscriptionBId)
      .query(`SELECT COUNT(*) AS c FROM dbo.billing_subscription_terms WHERE billing_subscription_id = @subId`);
    const beforeCount = Number(termsBefore.recordset[0]?.c ?? 0);
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${companyBId}/subscriptions/${subscriptionBId}/contractual-terms`,
      {
        method: "POST",
        token: companyAdminToken(),
        body: {
          agreedAmount: "1.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          seatMin: 1,
          seatMax: 1,
          effectiveFrom: "2027-06-01T00:00:00.000Z",
        },
      },
    );
    assert.equal(response.status, 403);
    const terms = await getPool()
      .request()
      .input("subId", sql.UniqueIdentifier, subscriptionBId)
      .query(`
        SELECT TOP 1 agreed_amount FROM dbo.billing_subscription_terms
        WHERE billing_subscription_id = @subId
        ORDER BY effective_from DESC
      `);
    const amount = terms.recordset[0]?.agreed_amount;
    assert.ok(amount === null || String(amount).trim() !== "1");
    const termsAfter = await getPool()
      .request()
      .input("subId", sql.UniqueIdentifier, subscriptionBId)
      .query(`SELECT COUNT(*) AS c FROM dbo.billing_subscription_terms WHERE billing_subscription_id = @subId`);
    assert.equal(Number(termsAfter.recordset[0]?.c ?? 0), beforeCount);
  });

  it("denies company admin updating seat quota mode via platform route", async () => {
    const before = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyBId)
      .query(`SELECT commercial_seat_quota_mode FROM dbo.company_settings WHERE company_id = @companyId`);
    const response = await apiRequest(
      baseUrl,
      `/api/platform/billing/companies/${companyBId}/commercial-seat-quota-settings`,
      {
        method: "PUT",
        token: companyAdminToken(),
        body: { mode: "ENFORCE" },
      },
    );
    assert.equal(response.status, 403);
    const after = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyBId)
      .query(`SELECT commercial_seat_quota_mode FROM dbo.company_settings WHERE company_id = @companyId`);
    assert.equal(after.recordset[0]?.commercial_seat_quota_mode, before.recordset[0]?.commercial_seat_quota_mode);
  });

  it("allows platform admin read without cross-tenant SQL drift", async () => {
    const response = await apiRequest(baseUrl, `/api/platform/billing/companies/${companyBId}/contracts`, {
      token: platformAdminToken,
    });
    assert.equal(response.status, 200);
    const body = response.body.data as { companyId?: string };
    assert.equal(String(body.companyId).toLowerCase(), companyBId.toLowerCase());
  });
});