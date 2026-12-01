/**
 * DIN-465 — commercial quota must not block attendance for existing active employees.
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { employeeService } from "../employees/employee.service";
import { billingCatalogService } from "./billing-catalog.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { companySettingsRepository } from "../../repositories/companies/company-settings.repository";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import {
  createIntegrationFixtureTracker,
  sweepFixtureCompaniesByPrefix,
} from "../../test-helpers/integration-cleanup";
import { createPlatformCompanyFixture } from "../../test-helpers/platform-company-fixture";
import { env } from "../../config/env";

const phone = (): string => `+54911${randomUUID().replace(/\D/g, "").slice(0, 8)}`;

describeDatabaseIntegration("DIN-465 commercial operational regression", () => {
  const fixtures = createIntegrationFixtureTracker();
  let previousGlobalMode: (typeof env)["COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE"];

  before(async () => {
    previousGlobalMode = env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE;
    env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = "ENFORCE";
    await setupDatabaseIntegration();
  });

  after(async () => {
    try {
      env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = previousGlobalMode;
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

  it("keeps existing employee active when at seat capacity (no silent deactivation)", async () => {
    const suffix = randomUUID().slice(0, 8);
    const fixture = await createPlatformCompanyFixture({
      name: `Ops reg ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `opsreg-${suffix}@test.local` },
    });
    const companyId = fixture.data.company.id;
    fixtures.trackCompany(companyId);
    await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
    const plan = await billingCatalogService.createPlan({
      planCode: `OPS_${suffix}`,
      displayName: "Ops regression",
      planKind: "CUSTOM",
    });
    await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      initialTerms: {
        agreedAmount: "100",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 1,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });
    const employee = await employeeService.create(companyId, {
      name: "Ops Worker",
      phoneNumber: phone(),
      employeeType: "fijo",
    });

    const row = await getPool()
      .request()
      .input("employeeId", sql.UniqueIdentifier, employee.id)
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT active FROM dbo.employees
        WHERE id = @employeeId AND company_id = @companyId
      `);
    assert.equal(row.recordset[0]?.active, true);
  });
});