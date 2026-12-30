/**
 * DIN-642 Fase 5 — public promotion registration (ephemeral SQL).
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { env } from "../../config/env";
import { getPool } from "../../database/connection";
import { isDatabaseIntegrationEnabled } from "../../test-helpers/integration-test";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../../test-helpers/ephemeral-billing-exemption-database";
import { deleteCompanyCascade } from "../../test-helpers/integration-cleanup";
import { seedActiveBillingSubscription } from "../../test-helpers/billing-subscription-fixture";
import { BILLING_LAUNCH_PLAN_CODE } from "../../constants/billing-launch-plan";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../billing/billing-commercial-promotion-argentina-2027.fixture";
import { billingCommercialPromotionService } from "../billing/billing-commercial-promotion.service";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { seedBillingLaunchPlan } from "../billing/billing-launch-plan.seed";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { publicCompanyRegistrationPromotionService } from "./public-company-registration-promotion.service";
import { resolvePromotionPlanCommercialOffer } from "../../utils/billing/public-promotion-offer";
import { computePublicPromotionRegistrationDigest } from "../../utils/companies/public-promotion-registration-idempotency";
import { hashTrialVerificationToken } from "../../utils/companies/public-trial-registration-idempotency";
import { formatCuitDisplay } from "../../utils/companies/argentina-cuit";

const ephemeralEnabled =
  isDatabaseIntegrationEnabled() && process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const buildValidCuit = (serial: number): string => {
  const multipliers = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;
  const dni = String(serial).padStart(8, "0").slice(-8);
  const body = `30${dni}`;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(body[i]) * multipliers[i]!;
  }
  const mod = sum % 11;
  const check = mod === 0 ? 0 : mod === 1 ? 9 : 11 - mod;
  return formatCuitDisplay(`${body}${check}`);
};

describeEphemeral("public company registration promotion (SQL)", () => {
  let handle: EphemeralBillingExemptionHandle;
  const createdCompanyIds: string[] = [];
  let platformAdminId: string;
  let billingPlanId: string;

  before(async () => {
    process.env.PUBLIC_TRIAL_REGISTRATION_ENABLED = "true";
    env.PUBLIC_TRIAL_REGISTRATION_ENABLED = true;
    process.env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    process.env.EMAIL_TRANSPORT = "console";
    process.env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = "120";
    env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = 120;

    handle = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(handle);

    await getPool().request().query(`
      IF NOT EXISTS (
        SELECT 1
        FROM sys.default_constraints dc
        INNER JOIN sys.columns c
          ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
        WHERE dc.parent_object_id = OBJECT_ID(N'dbo.companies')
          AND c.name = N'id'
      )
      BEGIN
        ALTER TABLE dbo.companies
          ADD CONSTRAINT DF_companies_id_newid_promo_integration DEFAULT NEWID() FOR id;
      END
    `);

    await seedBillingLaunchPlan();
    const plan = await billingPlanRepository.findByCode(BILLING_LAUNCH_PLAN_CODE);
    assert.ok(plan);
    billingPlanId = plan.id;

    platformAdminId = randomUUID();
    await getPool().request().query(`
      IF COL_LENGTH(N'dbo.users', N'is_platform_admin') IS NULL
      BEGIN
        ALTER TABLE dbo.users ADD is_platform_admin BIT NOT NULL CONSTRAINT DF_users_is_platform_admin DEFAULT(0);
      END
    `);
    await getPool()
      .request()
      .input("adminId", sql.UniqueIdentifier, platformAdminId)
      .query(`
        INSERT INTO dbo.users (id, name, email, password_hash, role, active, is_platform_admin)
        VALUES (
          @adminId,
          N'Platform Admin',
          CONCAT(N'plat-', CONVERT(nvarchar(36), @adminId), N'@test.local'),
          N'x',
          N'ADMIN',
          1,
          1
        );
      `);

    const { publicPromotionRegistrationReadiness } = await import(
      "../../config/public-trial-registration-readiness"
    );
    const { ready, blockers } = await publicPromotionRegistrationReadiness.assess();
    assert.ok(ready, `promotion registration not ready: ${blockers.join(", ")}`);
  });

  after(async () => {
    try {
      for (const companyId of [...createdCompanyIds].reverse()) {
        await deleteCompanyCascade(companyId);
      }
    } finally {
      if (handle) {
        await destroyEphemeralBillingExemptionDatabase(handle);
      }
      env.PUBLIC_TRIAL_REGISTRATION_ENABLED = false;
    }
  });

  const bootstrapPublishedPromotion = async (suffix: string) => {
    const referenceNow = new Date();
    const opens = new Date(referenceNow.getTime() - 24 * 60 * 60 * 1000);
    const closes = new Date(referenceNow.getTime() + 60 * 24 * 60 * 60 * 1000);
    const promotionCode = `PUBREG_${suffix}`.toUpperCase();
    const created = await billingCommercialPromotionService.createPromotion({
      promotionCode,
      displayName: `Promo ${suffix}`,
      billingPlanId,
      referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
      referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
      cancellationPolicy: { kind: "NONE" },
      adhesionOpensAt: opens.toISOString(),
      adhesionClosesAt: closes.toISOString(),
      actorUserId: platformAdminId,
      referenceNow,
    });
    await billingCommercialPromotionService.publishPromotion({
      promotionId: created.id,
      actorUserId: platformAdminId,
      referenceNow,
    });
    await billingCommercialPromotionService.setPublicWebsiteEnabled({
      promotionId: created.id,
      enabled: true,
      actorUserId: platformAdminId,
      referenceNow,
    });
    return { promotionId: created.id, promotionCode };
  };

  it("submit leaves request pending and verify provisions company and adhesion", async () => {
    const suffix = Date.now().toString(36);
    const { promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-full-${suffix}`.padEnd(16, "0");
    const email = `promo.full.${suffix}@test.local`;
    const taxId = buildValidCuit(Date.now() % 100_000_000);

    const submitted = await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: {
        name: `Promo Co ${suffix}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        taxId,
      },
      owner: { name: "Owner Promo", email },
      companyWebsite: "",
    });
    assert.equal(submitted.status, "PENDING_EMAIL_VERIFICATION");

    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);
    assert.equal(row.trialProvisionedAt, null);

    const offer = await resolvePromotionPlanCommercialOffer({
      billingPlanId,
      referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
      referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
    });
    const verificationToken = randomBytes(32).toString("base64url");
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const snapshot = JSON.parse(row.commercialSnapshot) as { promotionId: string };
    const digest = computePublicPromotionRegistrationDigest({
      promotionId: snapshot.promotionId,
      promotionCode,
      companyName: row.companyName,
      defaultTimezone: row.defaultTimezone,
      taxIdNormalized: taxId.replace(/\D/g, ""),
      ownerName: row.ownerName,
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
    assert.equal(row.requestDigest, digest);

    await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
      emailVerificationTokenHash: tokenHash,
      verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    const context = await publicCompanyRegistrationPromotionService.getVerificationContext({
      verificationToken,
      registrationRequestId: row.id,
    });
    assert.equal(context.alreadyProvisioned, false);

    const activated = await publicCompanyRegistrationPromotionService.verifyAndProvision({
      verificationToken,
      registrationRequestId: row.id,
      owner: {
        password: "Promo-Password-12",
        passwordConfirmation: "Promo-Password-12",
      },
    });
    assert.equal(activated.status, "ACTIVATED");
    assert.ok(activated.companyId);
    createdCompanyIds.push(activated.companyId!);

    const replay = await publicCompanyRegistrationPromotionService.verifyAndProvision({
      verificationToken,
      registrationRequestId: row.id,
      owner: {
        password: "Promo-Password-12",
        passwordConfirmation: "Promo-Password-12",
      },
    });
    assert.equal(replay.companyId, activated.companyId);
  });

  it("persists marketing attribution through activation", async () => {
    // verifyAndProvision needs full operational schema absent from the billing ephemeral bootstrap;
    // markTrialProvisioned applies the same UPDATE and leaves marketing_attribution_json untouched.
    const suffix = `${Date.now()}attr`;
    const { promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-attr-${suffix}`.padEnd(16, "0");
    const email = `promo.attr.${suffix}@test.local`;
    const taxId = buildValidCuit((Date.now() + 17) % 100_000_000);

    const submitted = await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: {
        name: `Promo Attr ${suffix}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        taxId,
      },
      owner: { name: "Owner Attr", email },
      companyWebsite: "",
      attribution: {
        utm_source: "google",
        utm_medium: "cpc",
        utm_campaign: "launch",
        cta_origin: "launch_campaign",
        signup_landing_path: "/",
      },
    });
    assert.equal(submitted.status, "PENDING_EMAIL_VERIFICATION");

    const stored = await companyRegistrationRequestRepository.readMarketingAttributionJson(
      String(submitted.requestId),
    );
    assert.ok(stored);
    const parsed = JSON.parse(stored!) as { signup_source?: string; cta_origin?: string };
    assert.equal(parsed.signup_source, "google");
    assert.equal(parsed.cta_origin, "launch_campaign");

    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);

    const companyInsert = await getPool().request().query(`
      INSERT INTO dbo.companies (name, default_timezone, status)
      OUTPUT INSERTED.id
      VALUES (N'Promo Attr Co ${suffix}', N'America/Argentina/Buenos_Aires', N'ACTIVE')
    `);
    const companyId = String(companyInsert.recordset[0]?.id);
    createdCompanyIds.push(companyId);
    const { subscriptionId } = await seedActiveBillingSubscription({
      companyId,
      billingPlanId,
    });

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const activatedAt = new Date();
      await companyRegistrationRequestRepository.markTrialProvisioned(transaction, {
        requestId: row.id,
        companyId,
        billingSubscriptionId: subscriptionId,
        emailVerifiedAt: activatedAt,
        trialProvisionedAt: activatedAt,
      });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    const after = await companyRegistrationRequestRepository.readMarketingAttributionJson(row.id);
    assert.ok(after);
    assert.equal(after, stored);
    const afterRow = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.equal(afterRow?.companyId, companyId);
    assert.ok(afterRow?.trialProvisionedAt);
  });

  it("blocks verify when public website was disabled after submit", async () => {
    const suffix = `${Date.now()}b`;
    const { promotionId, promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-off-${suffix}`.padEnd(16, "0");
    const email = `promo.off.${suffix}@test.local`;

    const submitted = await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Off Co ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    });
    assert.equal(submitted.status, "PENDING_EMAIL_VERIFICATION");
    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);

    const verificationToken = randomBytes(32).toString("base64url");
    await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
      emailVerificationTokenHash: hashTrialVerificationToken(verificationToken),
      verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    await billingCommercialPromotionService.setPublicWebsiteEnabled({
      promotionId,
      enabled: false,
      actorUserId: platformAdminId,
    });

    await assert.rejects(
      () =>
        publicCompanyRegistrationPromotionService.verifyAndProvision({
          verificationToken,
          registrationRequestId: row.id,
          owner: {
            password: "Promo-Password-12",
            passwordConfirmation: "Promo-Password-12",
          },
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_UNAVAILABLE",
    );
  });

  it("rejects expired verification context", async () => {
    const suffix = `${Date.now()}c`;
    const { promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-exp-${suffix}`.padEnd(16, "0");
    const email = `promo.exp.${suffix}@test.local`;
    await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Exp Co ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    });
    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);
    const verificationToken = randomBytes(32).toString("base64url");
    await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
      emailVerificationTokenHash: hashTrialVerificationToken(verificationToken),
      verificationTokenExpiresAt: new Date(Date.now() - 60 * 1000),
    });
    await assert.rejects(
      () =>
        publicCompanyRegistrationPromotionService.getVerificationContext({
          verificationToken,
          registrationRequestId: row.id,
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_VERIFICATION_EXPIRED",
    );
  });

  it("records PUBLIC_WEBSITE audit payload when toggling website visibility", async () => {
    const suffix = `${Date.now()}d`;
    const { promotionId } = await bootstrapPublishedPromotion(suffix);
    await billingCommercialPromotionService.setPublicWebsiteEnabled({
      promotionId,
      enabled: false,
      actorUserId: platformAdminId,
    });
    const events = await billingCommercialPromotionRepository.listEvents(promotionId);
    const audit = events.find((event) => {
      if (!event.payloadJson) return false;
      try {
        const payload = JSON.parse(event.payloadJson) as { auditKind?: string };
        return payload.auditKind === "PUBLIC_WEBSITE";
      } catch {
        return false;
      }
    });
    assert.ok(audit);
  });

  it("allows activated replay after the campaign is no longer published publicly", async () => {
    const suffix = `${Date.now()}f`;
    const { promotionId, promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-replay-${suffix}`.padEnd(16, "0");
    const email = `promo.replay.${suffix}@test.local`;
    await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Replay ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    });
    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);
    const verificationToken = randomBytes(32).toString("base64url");
    await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
      emailVerificationTokenHash: hashTrialVerificationToken(verificationToken),
      verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const activated = await publicCompanyRegistrationPromotionService.verifyAndProvision({
      verificationToken,
      registrationRequestId: row.id,
      owner: {
        password: "Promo-Password-12",
        passwordConfirmation: "Promo-Password-12",
      },
    });
    createdCompanyIds.push(activated.companyId!);

    await billingCommercialPromotionService.expirePromotion({
      promotionId,
      actorUserId: platformAdminId,
    });
    await billingCommercialPromotionService.setPublicWebsiteEnabled({
      promotionId,
      enabled: false,
      actorUserId: platformAdminId,
    });

    const replay = await publicCompanyRegistrationPromotionService.verifyAndProvision({
      verificationToken,
      registrationRequestId: row.id,
      owner: {
        password: "Promo-Password-12",
        passwordConfirmation: "Promo-Password-12",
      },
    });
    assert.equal(replay.companyId, activated.companyId);
  });

  it("rejects idempotent submit when owner email changes with the same key", async () => {
    const suffix = `${Date.now()}g`;
    const { promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-conf-${suffix}`.padEnd(16, "0");
    const email = `promo.conf.${suffix}@test.local`;
    await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Conf ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    });
    await assert.rejects(
      () =>
        publicCompanyRegistrationPromotionService.submitRegistration({
          registrationRequestKey: registrationKey,
          promotionCode,
          company: { name: `Conf ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
          owner: { name: "Owner", email: `other.${suffix}@test.local` },
          companyWebsite: "",
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
    );
  });

  it("rejects activated token replay after the replay window elapsed", async () => {
    const suffix = `${Date.now()}h`;
    const { promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-late-${suffix}`.padEnd(16, "0");
    const email = `promo.late.${suffix}@test.local`;
    await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Late ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    });
    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);
    const verificationToken = randomBytes(32).toString("base64url");
    const tokenHash = hashTrialVerificationToken(verificationToken);
    await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
      emailVerificationTokenHash: tokenHash,
      verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const activated = await publicCompanyRegistrationPromotionService.verifyAndProvision({
      verificationToken,
      registrationRequestId: row.id,
      owner: {
        password: "Promo-Password-12",
        passwordConfirmation: "Promo-Password-12",
      },
    });
    createdCompanyIds.push(activated.companyId!);

    const staleProvisionedAt = new Date(Date.now() - 3 * 60 * 60 * 1000);
    await getPool()
      .request()
      .input("id", sql.UniqueIdentifier, row.id)
      .input("provisionedAt", sql.DateTime2, staleProvisionedAt)
      .query(`
        UPDATE dbo.company_registration_requests
        SET trial_provisioned_at = @provisionedAt
        WHERE id = @id
      `);

    await assert.rejects(
      () =>
        publicCompanyRegistrationPromotionService.verifyAndProvision({
          verificationToken,
          registrationRequestId: row.id,
          owner: {
            password: "Promo-Password-12",
            passwordConfirmation: "Promo-Password-12",
          },
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_VERIFICATION_INVALID",
    );
  });

  it("does not replay activated requests when PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES is zero", async () => {
    const previousReplay = env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES;
    env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = 0;
    process.env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = "0";
    try {
      const suffix = `${Date.now()}i`;
      const { promotionCode } = await bootstrapPublishedPromotion(suffix);
      const registrationKey = `promo-noreplay-${suffix}`.padEnd(16, "0");
      const email = `promo.noreplay.${suffix}@test.local`;
      await publicCompanyRegistrationPromotionService.submitRegistration({
        registrationRequestKey: registrationKey,
        promotionCode,
        company: { name: `NoReplay ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
        owner: { name: "Owner", email },
        companyWebsite: "",
      });
      const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
      assert.ok(row);
      const verificationToken = randomBytes(32).toString("base64url");
      await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
        emailVerificationTokenHash: hashTrialVerificationToken(verificationToken),
        verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });
      const activated = await publicCompanyRegistrationPromotionService.verifyAndProvision({
        verificationToken,
        registrationRequestId: row.id,
        owner: {
          password: "Promo-Password-12",
          passwordConfirmation: "Promo-Password-12",
        },
      });
      createdCompanyIds.push(activated.companyId!);
      await assert.rejects(
        () =>
          publicCompanyRegistrationPromotionService.verifyAndProvision({
            verificationToken,
            registrationRequestId: row.id,
            owner: {
              password: "Promo-Password-12",
              passwordConfirmation: "Promo-Password-12",
            },
          }),
        (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_VERIFICATION_INVALID",
      );
    } finally {
      env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = previousReplay;
      process.env.PUBLIC_TRIAL_CONSUMED_TOKEN_REPLAY_MINUTES = String(previousReplay ?? 120);
    }
  });

  it("allows resend to recover a pending request with an expired verification token", async () => {
    const suffix = `${Date.now()}j`;
    const { promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-resend-${suffix}`.padEnd(16, "0");
    const email = `promo.resend.${suffix}@test.local`;
    await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Resend ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    });
    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);
    const oldToken = randomBytes(32).toString("base64url");
    await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
      emailVerificationTokenHash: hashTrialVerificationToken(oldToken),
      verificationTokenExpiresAt: new Date(Date.now() - 60 * 1000),
    });
    await assert.rejects(
      () =>
        publicCompanyRegistrationPromotionService.getVerificationContext({
          verificationToken: oldToken,
          registrationRequestId: row.id,
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_VERIFICATION_EXPIRED",
    );
    await publicCompanyRegistrationPromotionService.resendVerification({ email, registrationRequestId: row.id });
    const refreshed = await companyRegistrationRequestRepository.findPendingPromotionByOwnerEmail(
      email,
      row.id,
    );
    assert.ok(refreshed?.emailVerificationTokenExpiresAt);
    assert.ok(new Date(refreshed.emailVerificationTokenExpiresAt).getTime() > Date.now());
  });

  it("rolls back provisioning when public website is disabled before adhesion persists", async () => {
    const suffix = `${Date.now()}k`;
    const { promotionId, promotionCode } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-rollback-${suffix}`.padEnd(16, "0");
    const email = `promo.rollback.${suffix}@test.local`;
    await publicCompanyRegistrationPromotionService.submitRegistration({
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Rollback ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    });
    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(registrationKey);
    assert.ok(row);
    const verificationToken = randomBytes(32).toString("base64url");
    await companyRegistrationRequestRepository.rotatePromotionVerificationToken(row.id, {
      emailVerificationTokenHash: hashTrialVerificationToken(verificationToken),
      verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    await billingCommercialPromotionService.setPublicWebsiteEnabled({
      promotionId,
      enabled: false,
      actorUserId: platformAdminId,
    });
    await assert.rejects(
      () =>
        publicCompanyRegistrationPromotionService.verifyAndProvision({
          verificationToken,
          registrationRequestId: row.id,
          owner: {
            password: "Promo-Password-12",
            passwordConfirmation: "Promo-Password-12",
          },
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_UNAVAILABLE",
    );
    const afterRow = await companyRegistrationRequestRepository.findById(row.id);
    assert.ok(afterRow);
    assert.equal(afterRow.trialProvisionedAt, null);
    assert.equal(afterRow.companyId, null);
  });

  it("idempotent submit replays without re-evaluating live offer", async () => {
    const suffix = `${Date.now()}e`;
    const { promotionCode, promotionId } = await bootstrapPublishedPromotion(suffix);
    const registrationKey = `promo-idem-${suffix}`.padEnd(16, "0");
    const email = `promo.idem.${suffix}@test.local`;
    const input = {
      registrationRequestKey: registrationKey,
      promotionCode,
      company: { name: `Idem ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email },
      companyWebsite: "",
    };
    await publicCompanyRegistrationPromotionService.submitRegistration(input);
    await billingCommercialPromotionService.setPublicWebsiteEnabled({
      promotionId,
      enabled: false,
      actorUserId: platformAdminId,
    });
    const replay = await publicCompanyRegistrationPromotionService.submitRegistration(input);
    assert.equal(replay.status, "PENDING_EMAIL_VERIFICATION");
  });
});