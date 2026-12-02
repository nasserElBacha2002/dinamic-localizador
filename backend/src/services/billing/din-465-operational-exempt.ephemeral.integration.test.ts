/**
 * DIN-465 R2 — exempt company operational cycle on disposable DB (permanent exemption safe to destroy).
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { employeeService } from "../employees/employee.service";
import { manualAttendanceService } from "../attendance/manual-attendance.service";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { billingCatalogService } from "./billing-catalog.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { billingCompanyExemptionRepository } from "../../repositories/billing/billing-company-exemption.repository";
import { companySettingsRepository } from "../../repositories/companies/company-settings.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import { describeDatabaseIntegration } from "../../test-helpers/integration-test";
import { resolveIntegrationPlatformAdminEmail } from "../../test-helpers/integration-platform-admin";
import { createPlatformCompanyFixture } from "../../test-helpers/platform-company-fixture";
import {
  createCommercialOperationalWorkday,
  uniqueCommercialPhone,
} from "../../test-helpers/commercial-operational-workday-fixture";
import {
  bootstrapEphemeralIntegrationDatabase,
  createEphemeralIntegrationDatabase,
  destroyEphemeralIntegrationDatabase,
} from "../../test-helpers/ephemeral-integration-database";
import { resolveTestSqlProvisionCredentials } from "../../test-helpers/test-sql-credentials";
import { closeDatabase } from "../../database/connection";
import { env } from "../../config/env";
import { seedIntegrationFixturesOnPool } from "../../test-helpers/integration-database-seed";

describeDatabaseIntegration("DIN-465 exempt operational regression (ephemeral DB)", () => {
  it("allows hires and manual attendance under ENFORCE when company is exempt", async () => {
    const previousMode = env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE;
    env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = "ENFORCE";
    await closeDatabase();
    const credentials = resolveTestSqlProvisionCredentials();
    const handle = await createEphemeralIntegrationDatabase(credentials);
    await bootstrapEphemeralIntegrationDatabase(handle);
    await seedIntegrationFixturesOnPool(handle.pool);
    try {
      const admin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
      assert.ok(admin);
      const suffix = randomUUID().slice(0, 8);
      const fixture = await createPlatformCompanyFixture({
        name: `Ops reg exempt ${suffix}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `opsex-${suffix}@test.local` },
      });
      const companyId = fixture.data.company.id;
      await companySettingsRepository.update(companyId, { allowManualAttendanceCorrections: true });
      await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
      await billingCompanyExemptionRepository.insertPermanentIfAbsent({
        companyId,
        exemptionReason: "DIN-465 ephemeral exemption proof",
        createdSource: "DISPOSABLE_SEED",
        createdByUserId: admin.id,
      });
      const plan = await billingCatalogService.createPlan({
        planCode: `EXOPS_${suffix}`,
        displayName: "Exempt ops",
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

      const first = await employeeService.create(companyId, {
        name: "Exempt first",
        phoneNumber: uniqueCommercialPhone(),
        employeeType: "fijo",
      });
      const workday = await createCommercialOperationalWorkday(companyId, first.id, {
        trackCompany: () => {},
        trackEmployee: () => {},
        trackOperation: () => {},
        untrackCompany: () => {},
        cleanup: async () => {},
      });
      const checkIn = await manualAttendanceService.create(companyId, admin.id, {
        kind: "CHECK_IN",
        operationId: workday.operationId,
        employeeId: first.id,
        employeeWorkdayId: workday.employeeWorkdayId,
        occurredAt: new Date(workday.start.getTime() + 5 * 60 * 1000).toISOString(),
        reason: "DIN-465 exempt ops",
      });
      const checkOutAt = new Date(workday.end.getTime() - 5 * 60 * 1000).toISOString();
      await manualAttendanceService.create(companyId, admin.id, {
        kind: "CHECK_OUT",
        operationId: workday.operationId,
        employeeId: first.id,
        employeeWorkdayId: workday.employeeWorkdayId,
        occurredAt: checkOutAt,
        reason: "DIN-465 exempt salida",
      });
      const persisted = await getPool()
        .request()
        .input("id", sql.UniqueIdentifier, checkIn.id)
        .input("companyId", sql.UniqueIdentifier, companyId)
        .query(`
          SELECT arrival_source, checkout_source, checkout_at
          FROM dbo.attendance_records
          WHERE id = @id AND company_id = @companyId
        `);
      assert.equal(persisted.recordset[0]?.arrival_source, "MANUAL");
      assert.equal(persisted.recordset[0]?.checkout_source, "MANUAL");
      assert.ok(persisted.recordset[0]?.checkout_at);

      const second = await employeeService.create(companyId, {
        name: "Exempt second",
        phoneNumber: uniqueCommercialPhone(),
        employeeType: "fijo",
      });
      assert.notEqual(second.id, first.id);
    } finally {
      env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = previousMode;
      await closeDatabase();
      await destroyEphemeralIntegrationDatabase(handle);
    }
  });
});