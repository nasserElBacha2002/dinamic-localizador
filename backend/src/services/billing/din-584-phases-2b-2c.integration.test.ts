/**
 * DIN-584 phases 2B + 2C — commercial modality, limits, and operations.
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import {
  defaultTrialDurationDays,
  defaultTrialLocationMax,
  defaultTrialSeatMax,
} from "../../constants/billing-trial";
import { env } from "../../config/env";
import { billingCompanyCommercialModalityAdminService } from "./billing-company-commercial-modality-admin.service";
import { billingCompanyExemptionAdminService } from "./billing-company-exemption-admin.service";
import { billingPolicyService } from "./billing-policy.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { employeeService } from "../employees/employee.service";
import { serviceService } from "../locations/service.service";
import { commercialOperationalAccessService } from "./commercial-operational-access.service";
import { manualAttendanceService } from "../attendance/manual-attendance.service";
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
import { seedBillingTrialPlan } from "./billing-trial-plan.seed";
import { seedBillingLaunchPlan } from "./billing-launch-plan.seed";
import { billingCatalogService } from "./billing-catalog.service";
import { launchPlanFixedMonthlyUsd } from "../../utils/billing/launch-plan-contract";
import { BILLING_LAUNCH_INCLUDED_SEAT_MAX, BILLING_LAUNCH_INCLUDED_SEAT_MIN } from "../../constants/billing-launch-plan";
import {
  createCommercialOperationalWorkday,
  uniqueCommercialPhone,
} from "../../test-helpers/commercial-operational-workday-fixture";

const phone = (): string => uniqueCommercialPhone();
const suffix = () => randomUUID().slice(0, 8);

const seedTrialCompany = async (
  actorUserId: string,
  trackers: ReturnType<typeof createIntegrationFixtureTracker>,
) => {
  await seedBillingTrialPlan();
  const trialEnd = new Date(Date.now() + defaultTrialDurationDays() * 24 * 60 * 60 * 1000);
  const created = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
    company: {
      name: `DIN584 Trial ${suffix()}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `din584-${suffix()}@test.local` },
    },
    modality: "TRIAL",
    actorUserId,
    trialEndsAt: trialEnd,
  });
  trackers.trackCompany(created.company.id);
  const subscription = await billingSubscriptionService.getCurrentSubscription(created.company.id);
  assert.ok(subscription);
  return { companyId: created.company.id, subscription, trialEnd };
};

describeDatabaseIntegration("DIN-584 phases 2B and 2C integration", () => {
  const fixtures = createIntegrationFixtureTracker();
  let actorUserId = "";
  let previousGlobalMode: (typeof env)["COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE"];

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

  it("permanent exempt company resolves EXEMPTION_PERM policy", async () => {
    const onboarded =
      await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
        company: {
          name: `DIN584 Perm ${suffix()}`,
          defaultTimezone: "America/Argentina/Buenos_Aires",
          owner: { name: "Owner", email: `perm-${suffix()}@test.local` },
        },
        modality: "EXEMPTION_PERM",
        actorUserId,
        permanentExemptionReason: "Test permanent exemption",
      });
    fixtures.trackCompany(onboarded.company.id);
    const policy = await billingPolicyService.getCompanyBillingPolicy(onboarded.company.id);
    assert.equal(policy.commercialModality, "EXEMPTION_PERM");
    assert.equal(policy.isExempt, true);
  });

  it("revokes permanent exemption via audited revocation ledger", async () => {
    const onboarded =
      await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
        company: {
          name: `DIN584 Perm Revoke ${suffix()}`,
          defaultTimezone: "America/Argentina/Buenos_Aires",
          owner: { name: "Owner", email: `perm-revoke-${suffix()}@test.local` },
        },
        modality: "EXEMPTION_PERM",
        actorUserId,
        permanentExemptionReason: "Revocable test permanent",
      });
    fixtures.trackCompany(onboarded.company.id);
    await billingCompanyExemptionAdminService.revokePermanentExemption({
      companyId: onboarded.company.id,
      revocationReason: "Fin de exención de prueba",
      actorUserId,
    });
    const policy = await billingPolicyService.getCompanyBillingPolicy(onboarded.company.id);
    assert.equal(policy.commercialModality, "LEGACY_UNMARKED");
    assert.equal(policy.isExempt, false);
  });

  it("revokes temporary exemption", async () => {
    const onboarded =
      await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
        company: {
          name: `DIN584 Temp ${suffix()}`,
          defaultTimezone: "America/Argentina/Buenos_Aires",
          owner: { name: "Owner", email: `temp-${suffix()}@test.local` },
        },
        modality: "EXEMPTION_TEMP",
        actorUserId,
        temporaryExemption: {
          exemptionReason: "Cortesía temporal",
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
    fixtures.trackCompany(onboarded.company.id);
    await billingCompanyExemptionAdminService.revokeTemporaryExemption({
      companyId: onboarded.company.id,
      actorUserId,
    });
    const policy = await billingPolicyService.getCompanyBillingPolicy(onboarded.company.id);
    assert.equal(policy.commercialModality, "LEGACY_UNMARKED");
  });

  it("rejects trial seat 11 when global quota is DISABLED", async () => {
    env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = "DISABLED";
    const { companyId } = await seedTrialCompany(actorUserId, fixtures);
    const seatMax = defaultTrialSeatMax();
    for (let i = 0; i < seatMax; i += 1) {
      await employeeService.create(companyId, {
        name: `Emp ${i}`,
        phoneNumber: phone(),
        employeeType: "fijo",
      });
    }
    await assert.rejects(
      () =>
        employeeService.create(companyId, {
          name: "Over limit",
          phoneNumber: phone(),
          employeeType: "fijo",
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "COMMERCIAL_SEAT_LIMIT_EXCEEDED");
        return true;
      },
    );
    env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = previousGlobalMode;
  });

  it("rejects fourth operational location during trial", async () => {
    const { companyId } = await seedTrialCompany(actorUserId, fixtures);
    const max = defaultTrialLocationMax();
    for (let i = 0; i < max; i += 1) {
      await serviceService.create(companyId, {
        name: `Loc ${i} ${suffix()}`,
        address: "Test 123",
        neighborhood: "Centro",
        locality: "CABA",
        latitude: -34.6,
        longitude: -58.4,
        allowedRadiusMeters: 150,
      });
    }
    await assert.rejects(
      () =>
        serviceService.create(companyId, {
          name: `Loc extra ${suffix()}`,
          address: "Test 456",
          neighborhood: "Centro",
          locality: "CABA",
          latitude: -34.61,
          longitude: -58.41,
          allowedRadiusMeters: 150,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "COMMERCIAL_TRIAL_LOCATION_LIMIT");
        return true;
      },
    );
  });

  const seedExpiredTrialCompany = async (actor: string, track: typeof fixtures) => {
    await seedBillingTrialPlan();
    const trialStart = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
    const trialEnd = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const created = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
      company: {
        name: `DIN584 Expired ${suffix()}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `din584-exp-${suffix()}@test.local` },
      },
      modality: "TRIAL",
      actorUserId: actor,
      subscription: { effectiveFrom: trialStart },
      trialEndsAt: trialEnd,
    });
    track.trackCompany(created.company.id);
    const history = await billingSubscriptionService.listSubscriptionHistory(created.company.id);
    const subscription = history[0] ?? null;
    assert.ok(subscription);
    return { companyId: created.company.id, subscription };
  };

  it("trial expired blocks new operation but allows checkout on existing attendance", async () => {
    const { companyId, subscription } = await seedTrialCompany(actorUserId, fixtures);
    const employee = await employeeService.create(companyId, {
      name: "Ops Emp",
      phoneNumber: phone(),
      employeeType: "fijo",
    });

    const expiredAt = new Date(Date.now() - 60 * 60 * 1000);
    const checkInAt = new Date(expiredAt.getTime() - 30 * 60 * 1000);
    const checkoutAt = new Date(expiredAt.getTime() + 15 * 60 * 1000);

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

    const pool = getPool();
    await pool
      .request()
      .input("subscriptionId", sql.UniqueIdentifier, subscription.id)
      .input("expiredAt", sql.DateTime2, expiredAt)
      .query(`
        UPDATE dbo.billing_subscriptions
        SET effective_from = DATEADD(day, -14, @expiredAt)
        WHERE id = @subscriptionId;

        UPDATE dbo.billing_subscription_terms
        SET effective_from = DATEADD(day, -14, @expiredAt),
            effective_to = @expiredAt
        WHERE billing_subscription_id = @subscriptionId
          AND contract_kind = N'STANDARD_TRIAL'
          AND cancelled_at IS NULL;
      `);

    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assert.equal(policy.commercialModality, "TRIAL_EXPIRED_READ_ONLY");

    await assert.rejects(
      () => commercialOperationalAccessService.assertCanCreateOperation(companyId),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.match(String(error.code), /COMMERCIAL_TRIAL_EXPIRED/);
        return true;
      },
    );

    await assert.rejects(
      () =>
        manualAttendanceService.create(companyId, actorUserId, {
          kind: "CHECK_IN",
          operationId: workday.operationId,
          employeeId: employee.id,
          employeeWorkdayId: workday.employeeWorkdayId,
          occurredAt: new Date(expiredAt.getTime() + 5 * 60 * 1000).toISOString(),
          reason: "post-expiry check-in",
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "COMMERCIAL_TRIAL_EXPIRED_NEW_ATTENDANCE");
        return true;
      },
    );

    await manualAttendanceService.create(companyId, actorUserId, {
      kind: "CHECK_OUT",
      operationId: workday.operationId,
      employeeId: employee.id,
      employeeWorkdayId: workday.employeeWorkdayId,
      occurredAt: checkoutAt.toISOString(),
      reason: "post-expiry checkout",
    });
  });

  it("converts expired trial to STANDARD while preserving company_id", async () => {
    const launch = await seedBillingLaunchPlan({ strictInitialPrice: true });
    assert.ok(launch.priceId);
    const { companyId } = await seedExpiredTrialCompany(actorUserId, fixtures);
    const expiredPolicy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assert.equal(expiredPolicy.commercialModality, "TRIAL_EXPIRED_READ_ONLY");

    await billingCompanyCommercialModalityAdminService.convertTrial({
      companyId,
      target: "STANDARD",
      actorUserId,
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
      },
    });
    const converted = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assert.equal(converted.companyId.toUpperCase(), companyId.toUpperCase());
    assert.equal(converted.commercialModality, "STANDARD");
    assert.equal(converted.isExempt, false);
    assert.equal(converted.requiresPayment, true);
  });

  it("converts active trial to CUSTOM negotiated plan", async () => {
    const { companyId } = await seedTrialCompany(actorUserId, fixtures);
    const customPlan = await billingCatalogService.createPlan({
      planCode: `DIN584_CUSTOM_${suffix()}`,
      displayName: "Custom post-trial",
      planKind: "CUSTOM",
    });
    await billingCompanyCommercialModalityAdminService.convertTrial({
      companyId,
      target: "CUSTOM",
      actorUserId,
      paidTerms: {
        billingPlanId: customPlan.id,
        agreedAmount: "499.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: 1,
        seatMax: 50,
      },
    });
    const converted = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assert.equal(converted.commercialModality, "CUSTOM");
    assert.equal(converted.companyId.toUpperCase(), companyId.toUpperCase());
  });

  it("allows only one winner when two concurrent location creates compete for last trial slot", async () => {
    const { companyId } = await seedTrialCompany(actorUserId, fixtures);
    const max = defaultTrialLocationMax();
    for (let i = 0; i < max - 1; i += 1) {
      await serviceService.create(companyId, {
        name: `Loc ${i} ${suffix()}`,
        address: "Test 123",
        neighborhood: "Centro",
        locality: "CABA",
        latitude: -34.6 - i * 0.001,
        longitude: -58.4,
        allowedRadiusMeters: 150,
      });
    }
    const basePayload = {
      address: "Race 456",
      neighborhood: "Centro",
      locality: "CABA",
      latitude: -34.61,
      longitude: -58.41,
      allowedRadiusMeters: 150,
    };
    const outcomes = await Promise.allSettled([
      serviceService.create(companyId, { ...basePayload, name: `Race A ${suffix()}` }),
      serviceService.create(companyId, { ...basePayload, name: `Race B ${suffix()}` }),
    ]);
    const fulfilled = outcomes.filter((row) => row.status === "fulfilled");
    const rejected = outcomes.filter((row) => row.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const failure = rejected[0];
    assert.ok(failure && failure.status === "rejected");
    assert.ok(failure.reason instanceof AppError);
    assert.equal(failure.reason.code, "COMMERCIAL_TRIAL_LOCATION_LIMIT");
  });
});