/**
 * DIN-465 — additional SQL concurrency / import / reactivate scenarios for commercial seat quota.
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { randomUUID } from "node:crypto";
import { AppError } from "../../errors/app-error";
import { employeeService } from "../employees/employee.service";
import { employeeDeactivationService } from "../employees/employee-deactivation.service";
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

describeDatabaseIntegration("commercial seat quota extended concurrency", () => {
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

  const seedEnforceOneSeat = async () => {
    const suffix = randomUUID().slice(0, 8);
    const fixture = await createPlatformCompanyFixture({
      name: `Ext quota ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `extquota-${suffix}@test.local` },
    });
    const companyId = fixture.data.company.id;
    fixtures.trackCompany(companyId);
    await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
    const plan = await billingCatalogService.createPlan({
      planCode: `EXT_${suffix}`,
      displayName: "Extended quota test",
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
    return companyId;
  };

  it("allows only one winner between concurrent create and import batch", async () => {
    const companyId = await seedEnforceOneSeat();
    const results = await Promise.allSettled([
      employeeService.create(companyId, {
        name: "Concurrent single",
        phoneNumber: phone(),
        employeeType: "fijo",
      }),
      employeeService.createManyForImport(companyId, [
        {
          name: "Import A",
          phoneNumber: phone(),
          employeeType: "fijo",
        },
      ], null),
    ]);
    const successes = results.filter((r) => r.status === "fulfilled").length;
    const failures = results.filter((r) => r.status === "rejected").length;
    assert.equal(successes, 1);
    assert.equal(failures, 1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    assert.ok(rejected?.reason instanceof AppError);
    assert.equal((rejected.reason as AppError).code, "COMMERCIAL_SEAT_LIMIT_EXCEEDED");
  });

  it("allows only one of two concurrent reactivations when one seat remains", async () => {
    const companyId = await seedEnforceOneSeat();
    const first = await employeeService.create(companyId, {
      name: "Active",
      phoneNumber: phone(),
      employeeType: "fijo",
    });
    await employeeDeactivationService.deactivate(companyId, first.id, {
      confirmAffectedRelease: false,
    });
    const second = await employeeService.create(companyId, {
      name: "Bench",
      phoneNumber: phone(),
      employeeType: "fijo",
    });
    await employeeDeactivationService.deactivate(companyId, second.id, {
      confirmAffectedRelease: false,
    });

    const results = await Promise.allSettled([
      employeeService.update(companyId, first.id, { active: true }),
      employeeService.update(companyId, second.id, { active: true }),
    ]);
    const successes = results.filter((r) => r.status === "fulfilled").length;
    assert.equal(successes, 1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    assert.ok(rejected?.reason instanceof AppError);
    assert.equal((rejected.reason as AppError).code, "COMMERCIAL_SEAT_LIMIT_EXCEEDED");
  });

  it("allows over-capacity create under OBSERVE global mode", async () => {
    env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = "OBSERVE";
    const companyId = await seedEnforceOneSeat();
    await employeeService.create(companyId, {
      name: "Obs first",
      phoneNumber: phone(),
      employeeType: "fijo",
    });
    await employeeService.create(companyId, {
      name: "Obs second",
      phoneNumber: phone(),
      employeeType: "fijo",
    });
    env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = "ENFORCE";
  });
});