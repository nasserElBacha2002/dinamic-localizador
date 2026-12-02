/**
 * DIN-584 backend corrections — round 3 blockers.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, it } from "node:test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { env } from "../../config/env";
import { defaultTrialDurationDays } from "../../constants/billing-trial";
import { billingCompanyCommercialModalityAdminService } from "./billing-company-commercial-modality-admin.service";
import { billingPolicyService } from "./billing-policy.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { commercialOperationalAccessService } from "./commercial-operational-access.service";
import { employeeService } from "../employees/employee.service";
import { manualAttendanceService } from "../attendance/manual-attendance.service";
import { individualRecommendationService } from "../recommendation/individual-recommendation.service";
import { whatsappUsageQuotaService } from "../whatsapp/whatsapp-usage-quota.service";
import { publicCompanyRegistrationTrialService } from "../companies/public-company-registration-trial.service";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import { seedBillingTrialPlan } from "./billing-trial-plan.seed";
import { seedBillingLaunchPlan } from "./billing-launch-plan.seed";
import { billingCatalogService } from "./billing-catalog.service";
import { launchPlanFixedMonthlyUsd } from "../../utils/billing/launch-plan-contract";
import { BILLING_LAUNCH_INCLUDED_SEAT_MAX, BILLING_LAUNCH_INCLUDED_SEAT_MIN } from "../../constants/billing-launch-plan";
import {
  computePublicTrialRegistrationDigest,
  hashTrialVerificationToken,
} from "../../utils/companies/public-trial-registration-idempotency";
import { resolveConfiguredPublicTrialOffer } from "../../utils/billing/public-trial-offer";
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

describeDatabaseIntegration("DIN-584 backend corrections round 3", () => {
  const fixtures = createIntegrationFixtureTracker();
  let actorUserId = "";

  before(async () => {
    process.env.PUBLIC_TRIAL_REGISTRATION_ENABLED = "true";
    env.PUBLIC_TRIAL_REGISTRATION_ENABLED = true;
    process.env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    process.env.EMAIL_TRANSPORT = "console";
    env.EMAIL_TRANSPORT = "console";
    await setupDatabaseIntegration();
    const admin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(admin);
    actorUserId = admin.id;
    await seedBillingTrialPlan();
  });

  after(async () => {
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
        name: `DIN584 R3 Trial ${suffix()}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `din584-r3-${suffix()}@test.local` },
      },
      modality: "TRIAL",
      actorUserId,
      trialEndsAt: trialEnd,
    });
    fixtures.trackCompany(created.company.id);
    return created.company.id;
  };

  it("rolls back paid trial conversion when paid subscription creation fails", async () => {
    const launch = await seedBillingLaunchPlan({ strictInitialPrice: true });
    assert.ok(launch.priceId);
    const companyId = await seedTrialCompany();
    const historyBefore = await billingSubscriptionService.listSubscriptionHistory(companyId);
    const openBefore = historyBefore.filter(
      (row) => row.subscriptionStatus === "ACTIVE" || row.subscriptionStatus === "SCHEDULED",
    );
    assert.ok(openBefore.length >= 1);

    await assert.rejects(
      () =>
        billingCompanyCommercialModalityAdminService.convertTrial({
          companyId,
          target: "STANDARD",
          actorUserId,
          paidTerms: {
            billingPlanId: "00000000-0000-0000-0000-000000000099",
            agreedAmount: launchPlanFixedMonthlyUsd(),
            currency: "USD",
            billingPeriod: "MONTHLY",
            priceKind: "REGULAR",
            seatMin: BILLING_LAUNCH_INCLUDED_SEAT_MIN,
            seatMax: BILLING_LAUNCH_INCLUDED_SEAT_MAX,
          },
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "BILLING_PLAN_NOT_FOUND");
        return true;
      },
    );

    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assert.equal(policy.commercialModality, "TRIAL");
    const historyAfter = await billingSubscriptionService.listSubscriptionHistory(companyId);
    const openAfter = historyAfter.filter(
      (row) => row.subscriptionStatus === "ACTIVE" || row.subscriptionStatus === "SCHEDULED",
    );
    assert.equal(openAfter.length, openBefore.length);
  });

  it("replays paid conversion idempotently with adminRequestKey", async () => {
    const launch = await seedBillingLaunchPlan({ strictInitialPrice: true });
    assert.ok(launch.priceId);
    const companyId = await seedTrialCompany();
    const adminRequestKey = `din584-r3-convert-${suffix()}`.padEnd(12, "0");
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
    await billingCompanyCommercialModalityAdminService.convertTrial(payload);
    const history = await billingSubscriptionService.listSubscriptionHistory(companyId);
    const paidSubs = history.filter((row) => row.billingPlanId === launch.planId);
    assert.equal(paidSubs.length, 1);

    const stored = await billingSubscriptionRepository.findByCompanyAdminRequestKey(
      companyId,
      adminRequestKey,
    );
    assert.ok(stored);
    assert.equal(stored.id, paidSubs[0]!.id);
  });

  it("converts trial to permanent exemption atomically without leaving an open trial subscription", async () => {
    const companyId = await seedTrialCompany();
    await billingCompanyCommercialModalityAdminService.convertTrial({
      companyId,
      target: "EXEMPTION_PERM",
      actorUserId,
      permanentExemptionReason: "R3 atomic exemption",
    });
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assert.equal(policy.commercialModality, "EXEMPTION_PERM");
    const open = await billingSubscriptionService.getCurrentSubscription(companyId);
    assert.equal(open, null);
  });

  it("rejects retroactive and post-expiry check-ins but allows checkout on open attendance", async () => {
    const trialEnd = new Date(Date.now() + defaultTrialDurationDays() * 24 * 60 * 60 * 1000);
    const created = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
      company: {
        name: `DIN584 R3 Exp Att ${suffix()}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        owner: { name: "Owner", email: `exp-att-${suffix()}@test.local` },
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
    const retroCheckIn = new Date(expiredAt.getTime() - 2 * 60 * 60 * 1000);
    const postCheckIn = new Date(expiredAt.getTime() + 10 * 60 * 1000);
    const checkoutAt = new Date(expiredAt.getTime() + 30 * 60 * 1000);

    const workday = await createCommercialOperationalWorkday(companyId, employee.id, fixtures, undefined, {
      scheduledStart: new Date(retroCheckIn.getTime() - 2 * 60 * 60 * 1000),
      scheduledEnd: new Date(checkoutAt.getTime() + 2 * 60 * 60 * 1000),
    });

    await manualAttendanceService.create(companyId, actorUserId, {
      kind: "CHECK_IN",
      operationId: workday.operationId,
      employeeId: employee.id,
      employeeWorkdayId: workday.employeeWorkdayId,
      occurredAt: retroCheckIn.toISOString(),
      reason: "pre-expiry",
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

    await assert.rejects(
      () =>
        manualAttendanceService.create(companyId, actorUserId, {
          kind: "CHECK_IN",
          operationId: workday.operationId,
          employeeId: employee.id,
          employeeWorkdayId: workday.employeeWorkdayId,
          occurredAt: retroCheckIn.toISOString(),
          reason: "retro check-in after expiry",
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "COMMERCIAL_TRIAL_EXPIRED_NEW_ATTENDANCE");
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
          occurredAt: postCheckIn.toISOString(),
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
      reason: "valid checkout",
    });

    const workday2 = await createCommercialOperationalWorkday(companyId, employee.id, fixtures, undefined, {
      scheduledStart: new Date(expiredAt.getTime() + 60 * 60 * 1000),
      scheduledEnd: new Date(expiredAt.getTime() + 5 * 60 * 60 * 1000),
    });

    await assert.rejects(
      () =>
        manualAttendanceService.create(companyId, actorUserId, {
          kind: "CHECK_OUT",
          operationId: workday2.operationId,
          employeeId: employee.id,
          employeeWorkdayId: workday2.employeeWorkdayId,
          occurredAt: new Date(expiredAt.getTime() + 2 * 60 * 60 * 1000).toISOString(),
          reason: "checkout only",
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "COMMERCIAL_TRIAL_EXPIRED_NEW_ATTENDANCE");
        return true;
      },
    );
  });

  it("rejects verification replay with wrong token while accepting the consumed token", async () => {
    process.env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = "15";
    env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = 15;

    const offer = await resolveConfiguredPublicTrialOffer();
    const email = `din584-r3-replay-${suffix()}@test.local`;
    const key = `din584-r3-replay-${suffix()}`.padEnd(12, "0");
    const verificationToken = randomBytes(32).toString("base64url");
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const wrongToken = randomBytes(32).toString("base64url");
    const requestDigest = computePublicTrialRegistrationDigest({
      companyName: `DIN584 Replay ${suffix()}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      taxIdNormalized: String(Date.now()).padStart(11, "0").slice(-11),
      ownerName: "Replay Owner",
      ownerEmail: email,
      billingPlanId: offer.billingPlanId,
      billingPlanTierId: offer.billingPlanTierId,
      billingPlanPriceId: offer.billingPlanPriceId,
      amount: offer.agreedAmount,
      currency: offer.currency,
      billingPeriod: offer.billingPeriod,
      priceKind: offer.priceKind,
      seatMin: offer.seatMin,
      seatMax: offer.seatMax,
    });

    const created = await companyRegistrationRequestRepository.createTrialPending({
      companyName: `DIN584 Replay ${suffix()}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      ownerName: "Replay Owner",
      ownerEmailNormalized: email,
      billingPlanId: offer.billingPlanId,
      billingPlanTierId: offer.billingPlanTierId,
      billingPlanPriceId: offer.billingPlanPriceId,
      agreedAmount: offer.agreedAmount,
      currency: offer.currency,
      billingPeriod: offer.billingPeriod,
      priceKind: offer.priceKind,
      seatMin: offer.seatMin,
      seatMax: offer.seatMax,
      commercialSnapshot: "{}",
      idempotencyKey: key,
      requestDigest,
      taxIdNormalized: String(Date.now() + 1).padStart(11, "0").slice(-11),
      ownerPasswordHash: null,
      emailVerificationTokenHash: tokenHash,
      verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      offerValidatedAt: offer.validatedAt,
    });

    const activated = await publicCompanyRegistrationTrialService.verifyAndProvision({
      verificationToken,
      registrationRequestId: created.id,
      owner: { password: "Trial-Password-12", passwordConfirmation: "Trial-Password-12" },
    });
    assert.equal(activated.status, "ACTIVATED");
    assert.ok(activated.companyId);
    fixtures.trackCompany(activated.companyId!);

    await assert.rejects(
      () =>
        publicCompanyRegistrationTrialService.verifyAndProvision({
          verificationToken: wrongToken,
          registrationRequestId: created.id,
          owner: { password: "Trial-Password-12", passwordConfirmation: "Trial-Password-12" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_TRIAL_VERIFICATION_INVALID");
        return true;
      },
    );

    const replay = await publicCompanyRegistrationTrialService.verifyAndProvision({
      verificationToken,
      registrationRequestId: created.id,
      owner: { password: "Trial-Password-12", passwordConfirmation: "Trial-Password-12" },
    });
    assert.equal(replay.status, "ACTIVATED");
    assert.equal(replay.companyId, activated.companyId);
  });

  it("applies WhatsApp and AI trial cost controls without affecting non-trial companies", async () => {
    const previousGlobal = env.WHATSAPP_QUOTA_GLOBAL_MODE;
    env.WHATSAPP_QUOTA_GLOBAL_MODE = "ENFORCE";
    try {
      const trialCompanyId = await seedTrialCompany();
      const trialPolicy = await billingPolicyService.getCompanyBillingPolicy(trialCompanyId);
      assert.equal(trialPolicy.operationalRestriction, "TRIAL_LIMITS");

      const quotaResolved = await whatsappUsageQuotaService.resolvePolicy(trialCompanyId);
      assert.notEqual(quotaResolved.kind, "error");
      if (quotaResolved.kind !== "error") {
        assert.equal(whatsappUsageQuotaService.effectiveMode(quotaResolved.value), "ENFORCE");
        assert.ok(quotaResolved.value.dailyOutbounds <= env.PUBLIC_TRIAL_WHATSAPP_DAILY_OUTBOUNDS);
      }

      const customPlan = await billingCatalogService.createPlan({
        planCode: `DIN584_R3_NONTRIAL_${suffix()}`,
        displayName: "Non trial",
        planKind: "CUSTOM",
      });
      const nonTrial = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
        company: {
          name: `DIN584 R3 Paid ${suffix()}`,
          defaultTimezone: "America/Argentina/Buenos_Aires",
          owner: { name: "Owner", email: `paid-${suffix()}@test.local` },
        },
        modality: "CUSTOM",
        actorUserId,
        subscription: {
          billingPlanId: customPlan.id,
          agreedAmount: "100.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          priceKind: "REGULAR",
          seatMin: 1,
          seatMax: 20,
        },
      });
      fixtures.trackCompany(nonTrial.company.id);

      const nonTrialQuota = await whatsappUsageQuotaService.resolvePolicy(nonTrial.company.id);
      assert.equal(nonTrialQuota.kind, "configured");
      if (nonTrialQuota.kind === "configured") {
        assert.equal(whatsappUsageQuotaService.effectiveMode(nonTrialQuota.value), "OFF");
      }

      const workday = await createCommercialOperationalWorkday(
        trialCompanyId,
        (
          await employeeService.create(trialCompanyId, {
            name: "AI Emp",
            phoneNumber: phone(),
            employeeType: "fijo",
          })
        ).id,
        fixtures,
      );
      await assert.rejects(
        () =>
          individualRecommendationService.recommendEmployees(
            trialCompanyId,
            workday.operationId,
            3,
          ),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, "COMMERCIAL_TRIAL_RESTRICTED_AI");
          return true;
        },
      );
    } finally {
      env.WHATSAPP_QUOTA_GLOBAL_MODE = previousGlobal;
    }
  });

  it("converts to CUSTOM in a single transaction preserving company_id", async () => {
    const companyId = await seedTrialCompany();
    const customPlan = await billingCatalogService.createPlan({
      planCode: `DIN584_R3_CUSTOM_${suffix()}`,
      displayName: "Custom conversion",
      planKind: "CUSTOM",
    });
    await billingCompanyCommercialModalityAdminService.convertTrial({
      companyId,
      target: "CUSTOM",
      actorUserId,
      paidTerms: {
        billingPlanId: customPlan.id,
        agreedAmount: "250.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: 1,
        seatMax: 30,
      },
    });
    const policy = await billingPolicyService.getCompanyBillingPolicy(companyId);
    assert.equal(policy.commercialModality, "CUSTOM");
    assert.equal(policy.companyId.toUpperCase(), companyId.toUpperCase());
  });
});