/**
 * DIN-465 R2 — operational attendance under commercial quota policies (real services + SQL).
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { employeeService } from "../employees/employee.service";
import { manualAttendanceService } from "../attendance/manual-attendance.service";
import { billingCatalogService } from "./billing-catalog.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { companySettingsRepository } from "../../repositories/companies/company-settings.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { resolveIntegrationPlatformAdminEmail } from "../../test-helpers/integration-platform-admin";
import {
  createIntegrationFixtureTracker,
  sweepFixtureCompaniesByPrefix,
} from "../../test-helpers/integration-cleanup";
import { createPlatformCompanyFixture } from "../../test-helpers/platform-company-fixture";
import {
  createCommercialOperationalWorkday,
  uniqueCommercialPhone,
} from "../../test-helpers/commercial-operational-workday-fixture";
import { env } from "../../config/env";

type QuotaScenario = {
  label: string;
  globalMode: typeof env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE;
  companyMode: "DISABLED" | "OBSERVE" | "ENFORCE" | null;
  seatMax: number | null;
  withSubscription: boolean;
  expectBlockSecondHire: boolean;
};

const runManualAttendanceCycle = async (
  companyId: string,
  actorUserId: string,
  employeeId: string,
  fixtures: ReturnType<typeof createIntegrationFixtureTracker>,
): Promise<string> => {
  const workday = await createCommercialOperationalWorkday(companyId, employeeId, fixtures);
  const checkInAt = new Date(workday.start.getTime() + 5 * 60 * 1000).toISOString();
  const created = await manualAttendanceService.create(companyId, actorUserId, {
    kind: "CHECK_IN",
    operationId: workday.operationId,
    employeeId,
    employeeWorkdayId: workday.employeeWorkdayId,
    occurredAt: checkInAt,
    reason: "DIN-465 ops regression",
  });
  const checkoutAt = new Date(workday.end.getTime() - 10 * 60 * 1000).toISOString();
  await manualAttendanceService.create(companyId, actorUserId, {
    kind: "CHECK_OUT",
    operationId: workday.operationId,
    employeeId,
    employeeWorkdayId: workday.employeeWorkdayId,
    occurredAt: checkoutAt,
    reason: "DIN-465 salida",
  });
  const persisted = await getPool()
    .request()
    .input("id", sql.UniqueIdentifier, created.id)
    .input("companyId", sql.UniqueIdentifier, companyId)
    .query(`
      SELECT arrival_source, checkout_source
      FROM dbo.attendance_records
      WHERE id = @id AND company_id = @companyId
    `);
  assert.equal(persisted.recordset[0]?.arrival_source, "MANUAL");
  assert.equal(persisted.recordset[0]?.checkout_source, "MANUAL");
  return created.id;
};

describeDatabaseIntegration("DIN-465 commercial operational regression", () => {
  const fixtures = createIntegrationFixtureTracker();
  let previousGlobalMode: (typeof env)["COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE"];
  let actorUserId = "";

  before(async () => {
    previousGlobalMode = env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE;
    await setupDatabaseIntegration();
    const admin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(admin);
    actorUserId = admin.id;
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

  const scenarios: QuotaScenario[] = [
    {
      label: "no commercial contract",
      globalMode: "DISABLED",
      companyMode: null,
      seatMax: null,
      withSubscription: false,
      expectBlockSecondHire: false,
    },
    {
      label: "at capacity DISABLED",
      globalMode: "DISABLED",
      companyMode: null,
      seatMax: 1,
      withSubscription: true,
      expectBlockSecondHire: false,
    },
    {
      label: "at capacity OBSERVE",
      globalMode: "OBSERVE",
      companyMode: null,
      seatMax: 1,
      withSubscription: true,
      expectBlockSecondHire: false,
    },
    {
      label: "at capacity ENFORCE",
      globalMode: "ENFORCE",
      companyMode: "ENFORCE",
      seatMax: 1,
      withSubscription: true,
      expectBlockSecondHire: true,
    },
    {
      label: "unlimited seats",
      globalMode: "ENFORCE",
      companyMode: "ENFORCE",
      seatMax: null,
      withSubscription: true,
      expectBlockSecondHire: false,
    },
  ];

  for (const scenario of scenarios) {
    it(`operational attendance cycle (${scenario.label})`, async () => {
      env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = scenario.globalMode;
      const suffix = randomUUID().slice(0, 8);
      const fixture = await createPlatformCompanyFixture({
        name: `Ops reg ${suffix}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `opsreg-${suffix}@test.local` },
      });
      const companyId = fixture.data.company.id;
      fixtures.trackCompany(companyId);

      await companySettingsRepository.update(companyId, {
        allowManualAttendanceCorrections: true,
      });
      if (scenario.companyMode) {
        await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, scenario.companyMode);
      }

      if (scenario.withSubscription) {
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
            seatMax: scenario.seatMax,
            effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
          },
        });
      }

      const first = await employeeService.create(companyId, {
        name: "First collaborator",
        phoneNumber: uniqueCommercialPhone(),
        employeeType: "fijo",
      });
      await runManualAttendanceCycle(companyId, actorUserId, first.id, fixtures);

      const secondAttempt = employeeService.create(companyId, {
        name: "Second collaborator",
        phoneNumber: uniqueCommercialPhone(),
        employeeType: "fijo",
      });

      if (scenario.expectBlockSecondHire) {
        await assert.rejects(
          secondAttempt,
          (error: unknown) =>
            error instanceof AppError && error.code === "COMMERCIAL_SEAT_LIMIT_EXCEEDED",
        );
        const activeCount = await getPool()
          .request()
          .input("companyId", sql.UniqueIdentifier, companyId)
          .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND active = 1`);
        assert.equal(Number(activeCount.recordset[0]?.c), 1);
        await runManualAttendanceCycle(companyId, actorUserId, first.id, fixtures);
      } else {
        const second = await secondAttempt;
        await runManualAttendanceCycle(companyId, actorUserId, second.id, fixtures);
      }
    });
  }
});