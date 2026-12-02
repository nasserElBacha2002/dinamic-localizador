/**
 * DIN-584 backend corrections — round 4 (idempotency, trial WhatsApp enforce, checkout guard).
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { env } from "../../config/env";
import { WHATSAPP_QUOTA_REASON_CODES } from "../../constants/whatsapp-usage-quota";
import { defaultTrialDurationDays } from "../../constants/billing-trial";
import { billingCompanyCommercialModalityAdminService } from "./billing-company-commercial-modality-admin.service";
import { billingPolicyService } from "./billing-policy.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { employeeService } from "../employees/employee.service";
import { manualAttendanceService } from "../attendance/manual-attendance.service";
import { whatsappUsageQuotaService } from "../whatsapp/whatsapp-usage-quota.service";
import { userRepository } from "../../repositories/identity/user.repository";
import { seedBillingTrialPlan } from "./billing-trial-plan.seed";
import { seedBillingLaunchPlan } from "./billing-launch-plan.seed";
import { launchPlanFixedMonthlyUsd } from "../../utils/billing/launch-plan-contract";
import { BILLING_LAUNCH_INCLUDED_SEAT_MAX, BILLING_LAUNCH_INCLUDED_SEAT_MIN } from "../../constants/billing-launch-plan";
import { billingCatalogService } from "./billing-catalog.service";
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
import {
  createCommercialOperationalWorkday,
  uniqueCommercialPhone,
} from "../../test-helpers/commercial-operational-workday-fixture";

const suffix = () => randomUUID().slice(0, 8);
const phone = (): string => uniqueCommercialPhone();

describeDatabaseIntegration("DIN-584 backend corrections round 4", () => {
  const fixtures = createIntegrationFixtureTracker();
  let actorUserId = "";
  let previousWhatsappGlobal: (typeof env)["WHATSAPP_QUOTA_GLOBAL_MODE"];
  let previousTrialDailyTurns: number;

  before(async () => {
    previousWhatsappGlobal = env.WHATSAPP_QUOTA_GLOBAL_MODE;
    previousTrialDailyTurns = env.PUBLIC_TRIAL_WHATSAPP_DAILY_TURNS;
    await setupDatabaseIntegration();
    const admin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(admin);
    actorUserId = admin.id;
    await seedBillingTrialPlan();
  });

  after(async () => {
    env.WHATSAPP_QUOTA_GLOBAL_MODE = previousWhatsappGlobal;
    env.PUBLIC_TRIAL_WHATSAPP_DAILY_TURNS = previousTrialDailyTurns;
    try {
      await fixtures.cleanup();
      await sweepFixtureCompaniesByPrefix();
    } finally {
      await teardownDatabaseIntegration();
    }
  });

  const seedTrialCompany = async () => {
    const trialEnd = new Date(Date.now() + defaultTrialDurationDays() * 24 * 60 * 60 * 1000);
    const created = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
      company: {
        name: `DIN584 R4 Trial ${suffix()}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `din584-r4-${suffix()}@test.local` },
      },
      modality: "TRIAL",
      actorUserId,
      trialEndsAt: trialEnd,
    });
    fixtures.trackCompany(created.company.id);
    return created.company.id;
  };

  const countConversionAudits = async (companyId: string): Promise<number> => {
    const row = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("action", sql.NVarChar(100), "COMMERCIAL_TRIAL_CONVERTED")
      .query(`
        SELECT COUNT(*) AS total
        FROM dbo.audit_logs
        WHERE company_id = @companyId
          AND action = @action
      `);
    return Number(row.recordset[0]?.total ?? 0);
  };

  it("replays convertTrial twice with same adminRequestKey without duplicate subscriptions or audits", async () => {
    const launch = await seedBillingLaunchPlan({ strictInitialPrice: true });
    assert.ok(launch.priceId);
    const companyId = await seedTrialCompany();
    const adminRequestKey = `din584-r4-convert-${suffix()}`.padEnd(12, "0");
    const effectiveFrom = new Date();
    const payload = {
      companyId,
      target: "STANDARD" as const,
      actorUserId,
      adminRequestKey,
      paidTerms: {
        billingPlanId: launch.planId,
        billingPlanTierId: launch.tierId,
        billingPlanPriceId: launch.priceId,
        agreedAmount: launchPlanFixedMonthlyUsd(),
        currency: "USD" as const,
        billingPeriod: "MONTHLY" as const,
        priceKind: "REGULAR" as const,
        seatMin: BILLING_LAUNCH_INCLUDED_SEAT_MIN,
        seatMax: BILLING_LAUNCH_INCLUDED_SEAT_MAX,
        effectiveFrom,
      },
    };

    const firstPolicy = await billingCompanyCommercialModalityAdminService.convertTrial(payload);
    assert.equal(firstPolicy.commercialModality, "STANDARD");

    const auditsAfterFirst = await countConversionAudits(companyId);
    const historyAfterFirst = await billingSubscriptionService.listSubscriptionHistory(companyId);
    const paidAfterFirst = historyAfterFirst.filter((row) => row.billingPlanId === launch.planId);
    assert.equal(paidAfterFirst.length, 1);

    const secondPolicy = await billingCompanyCommercialModalityAdminService.convertTrial(payload);
    assert.equal(secondPolicy.commercialModality, "STANDARD");
    assert.equal(secondPolicy.companyId.toUpperCase(), companyId.toUpperCase());

    const auditsAfterSecond = await countConversionAudits(companyId);
    const historyAfterSecond = await billingSubscriptionService.listSubscriptionHistory(companyId);
    const paidAfterSecond = historyAfterSecond.filter((row) => row.billingPlanId === launch.planId);
    assert.equal(paidAfterSecond.length, 1);
    assert.equal(auditsAfterSecond, auditsAfterFirst);
  });

  it("rejects convertTrial replay when payload differs under the same adminRequestKey", async () => {
    const launch = await seedBillingLaunchPlan({ strictInitialPrice: true });
    assert.ok(launch.priceId);
    const companyId = await seedTrialCompany();
    const adminRequestKey = `din584-r4-mismatch-${suffix()}`.padEnd(12, "0");
    const effectiveFrom = new Date();
    await billingCompanyCommercialModalityAdminService.convertTrial({
      companyId,
      target: "STANDARD",
      actorUserId,
      adminRequestKey,
      paidTerms: {
        billingPlanId: launch.planId,
        billingPlanTierId: launch.tierId,
        billingPlanPriceId: launch.priceId,
        agreedAmount: launchPlanFixedMonthlyUsd(),
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: BILLING_LAUNCH_INCLUDED_SEAT_MIN,
        seatMax: BILLING_LAUNCH_INCLUDED_SEAT_MAX,
        effectiveFrom,
      },
    });

    await assert.rejects(
      () =>
        billingCompanyCommercialModalityAdminService.convertTrial({
          companyId,
          target: "STANDARD",
          actorUserId,
          adminRequestKey,
          paidTerms: {
            billingPlanId: launch.planId,
            billingPlanTierId: launch.tierId,
            billingPlanPriceId: launch.priceId,
            agreedAmount: "999.000000",
            currency: "USD",
            billingPeriod: "MONTHLY",
            priceKind: "REGULAR",
            seatMin: BILLING_LAUNCH_INCLUDED_SEAT_MIN,
            seatMax: BILLING_LAUNCH_INCLUDED_SEAT_MAX,
            effectiveFrom,
          },
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "BILLING_ADMIN_REQUEST_PAYLOAD_MISMATCH");
        return true;
      },
    );
  });

  it("enforces trial WhatsApp turns when global quota mode is OFF and blocks overflow", async () => {
    env.WHATSAPP_QUOTA_GLOBAL_MODE = "OFF";
    env.PUBLIC_TRIAL_WHATSAPP_DAILY_TURNS = 1;
    process.env.PUBLIC_TRIAL_WHATSAPP_DAILY_TURNS = "1";

    const trialCompanyId = await seedTrialCompany();
    const employee = await employeeService.create(trialCompanyId, {
      name: "WA Trial Emp",
      phoneNumber: phone(),
      employeeType: "fijo",
    });

    const resolved = await whatsappUsageQuotaService.resolvePolicy(trialCompanyId);
    assert.notEqual(resolved.kind, "error");
    if (resolved.kind === "error") {
      return;
    }
    assert.equal(whatsappUsageQuotaService.effectiveMode(resolved.value), "ENFORCE");

    const first = await whatsappUsageQuotaService.admitNonCriticalTurn({
      companyId: trialCompanyId,
      employeeId: employee.id,
      messageSid: `SM${suffix()}`,
      classification: "EMPLOYEE_MENU",
    });
    assert.equal(first.decision, "ADMITTED");

    const second = await whatsappUsageQuotaService.admitNonCriticalTurn({
      companyId: trialCompanyId,
      employeeId: employee.id,
      messageSid: `SM${suffix()}`,
      classification: "EMPLOYEE_MENU",
    });
    assert.notEqual(second.decision, "ADMITTED");
    assert.equal(second.reasonCode, WHATSAPP_QUOTA_REASON_CODES.BLOCKED_DAILY_TURNS);

    const customPlan = await billingCatalogService.createPlan({
      planCode: `DIN584_R4_PAID_${suffix()}`,
      displayName: "Paid non-trial",
      planKind: "CUSTOM",
    });
    const paid = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
      company: {
        name: `DIN584 R4 Paid ${suffix()}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `paid-r4-${suffix()}@test.local` },
      },
      modality: "CUSTOM",
      actorUserId,
      subscription: {
        billingPlanId: customPlan.id,
        agreedAmount: "120.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: 1,
        seatMax: 10,
      },
    });
    fixtures.trackCompany(paid.company.id);
    const paidEmployee = await employeeService.create(paid.company.id, {
      name: "Paid Emp",
      phoneNumber: phone(),
      employeeType: "fijo",
    });
    const paidAdmit = await whatsappUsageQuotaService.admitNonCriticalTurn({
      companyId: paid.company.id,
      employeeId: paidEmployee.id,
      messageSid: `SM${suffix()}`,
      classification: "EMPLOYEE_MENU",
    });
    assert.equal(paidAdmit.reasonCode, WHATSAPP_QUOTA_REASON_CODES.MODE_OFF);
  });

  it("allows checkout when persisted arrival precedes trial end and blocks late arrivals", async () => {
    const trialEnd = new Date(Date.now() + defaultTrialDurationDays() * 24 * 60 * 60 * 1000);
    const created = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
      company: {
        name: `DIN584 R4 Att ${suffix()}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `att-r4-${suffix()}@test.local` },
      },
      modality: "TRIAL",
      actorUserId,
      trialEndsAt: trialEnd,
    });
    fixtures.trackCompany(created.company.id);
    const companyId = created.company.id;
    const subscription = await billingSubscriptionService.getCurrentSubscription(companyId);
    assert.ok(subscription);

    const employee = await employeeService.create(companyId, {
      name: "Att Emp",
      phoneNumber: phone(),
      employeeType: "fijo",
    });

    const expiredAt = new Date(Date.now() - 60 * 60 * 1000);
    const checkInAt = new Date(expiredAt.getTime() - 30 * 60 * 1000);
    const checkoutAt = new Date(expiredAt.getTime() + 30 * 60 * 1000);

    const workday = await createCommercialOperationalWorkday(companyId, employee.id, fixtures, undefined, {
      scheduledStart: new Date(checkInAt.getTime() - 2 * 60 * 60 * 1000),
      scheduledEnd: new Date(checkoutAt.getTime() + 2 * 60 * 60 * 1000),
    });

    await manualAttendanceService.create(companyId, actorUserId, {
      kind: "CHECK_IN",
      operationId: workday.operationId,
      employeeId: employee.id,
      employeeWorkdayId: workday.employeeWorkdayId,
      occurredAt: checkInAt.toISOString(),
      reason: "pre-expiry check-in",
    });

    const workdayLate = await createCommercialOperationalWorkday(companyId, employee.id, fixtures, undefined, {
      scheduledStart: new Date(checkInAt.getTime() - 4 * 60 * 60 * 1000),
      scheduledEnd: new Date(expiredAt.getTime() + 5 * 60 * 60 * 1000),
    });
    const lateCheckInAt = new Date(expiredAt.getTime() - 45 * 60 * 1000);
    const lateAttendance = await manualAttendanceService.create(companyId, actorUserId, {
      kind: "CHECK_IN",
      operationId: workdayLate.operationId,
      employeeId: employee.id,
      employeeWorkdayId: workdayLate.employeeWorkdayId,
      occurredAt: lateCheckInAt.toISOString(),
      reason: "second pre-expiry check-in",
    });

    await getPool()
      .request()
      .input("subscriptionId", sql.UniqueIdentifier, subscription.id)
      .input("expiredAt", sql.DateTime2, expiredAt)
      .query(`
        UPDATE dbo.billing_subscriptions
        SET effective_from = DATEADD(day, -14, @expiredAt),
            effective_to = @expiredAt
        WHERE id = @subscriptionId;

        UPDATE dbo.billing_subscription_terms
        SET effective_from = DATEADD(day, -14, @expiredAt),
            effective_to = @expiredAt
        WHERE billing_subscription_id = @subscriptionId
          AND contract_kind = N'STANDARD_TRIAL'
          AND cancelled_at IS NULL;
      `);

    await manualAttendanceService.create(companyId, actorUserId, {
      kind: "CHECK_OUT",
      operationId: workday.operationId,
      employeeId: employee.id,
      employeeWorkdayId: workday.employeeWorkdayId,
      occurredAt: checkoutAt.toISOString(),
      reason: "valid checkout",
    });

    await getPool()
      .request()
      .input("attendanceId", sql.UniqueIdentifier, lateAttendance.id)
      .input("lateReceived", sql.DateTime2, new Date(expiredAt.getTime() + 15 * 60 * 1000))
      .query(`
        UPDATE dbo.attendance_records
        SET received_at = @lateReceived
        WHERE id = @attendanceId
      `);

    await assert.rejects(
      () =>
        manualAttendanceService.create(companyId, actorUserId, {
          kind: "CHECK_OUT",
          operationId: workdayLate.operationId,
          employeeId: employee.id,
          employeeWorkdayId: workdayLate.employeeWorkdayId,
          occurredAt: new Date(expiredAt.getTime() + 3 * 60 * 60 * 1000).toISOString(),
          reason: "checkout with late persisted arrival",
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "COMMERCIAL_TRIAL_EXPIRED_CHECKOUT");
        return true;
      },
    );
  });
});