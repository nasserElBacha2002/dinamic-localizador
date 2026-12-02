/**
 * DIN-584 migrations 181–184 — rollback protections (real SQL execution).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { getPool } from "./connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { applySqlScriptInTransaction } from "./run-migrations";
import { billingCompanyCommercialModalityAdminService } from "../services/billing/billing-company-commercial-modality-admin.service";
import { userRepository } from "../repositories/identity/user.repository";
import { resolveIntegrationPlatformAdminEmail } from "../test-helpers/integration-platform-admin";
import { seedBillingTrialPlan } from "../services/billing/billing-trial-plan.seed";
import { defaultTrialDurationDays } from "../constants/billing-trial";
import { deleteCompanyCascade } from "../test-helpers/integration-cleanup";
import { randomUUID, randomBytes } from "node:crypto";
import { companyRegistrationRequestRepository } from "../repositories/companies/company-registration-request.repository";
import { resolveConfiguredPublicTrialOffer } from "../utils/billing/public-trial-offer";
import { computePublicTrialRegistrationDigest, hashTrialVerificationToken } from "../utils/companies/public-trial-registration-idempotency";

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const readRollback = (file: string): string =>
  readFileSync(join(migrationsDir, "rollback", file), "utf8");

describeDatabaseIntegration("migration 181-184 DIN-584 rollback protections", () => {
  let fixtureCompanyId: string | null = null;

  before(async () => {
    await setupDatabaseIntegration();
    await seedBillingTrialPlan();
    const trialTerms = await getPool().request().query(`
      SELECT TOP 1 id FROM dbo.billing_subscription_terms WHERE contract_kind = N'STANDARD_TRIAL'
    `);
    if (!trialTerms.recordset[0]) {
      const admin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
      assert.ok(admin);
      const trialEnd = new Date(Date.now() + defaultTrialDurationDays() * 24 * 60 * 60 * 1000);
      const created = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
        company: {
          name: `DIN584 Rollback Fixture ${randomUUID().slice(0, 8)}`,
          defaultTimezone: "America/Argentina/Buenos_Aires",
          owner: { name: "Owner", email: `din584-rb-${randomUUID().slice(0, 8)}@test.local` },
        },
        modality: "TRIAL",
        actorUserId: admin.id,
        trialEndsAt: trialEnd,
      });
      fixtureCompanyId = created.company.id;
    }
  });

  after(async () => {
    if (fixtureCompanyId) {
      await deleteCompanyCascade(fixtureCompanyId);
    }
    await teardownDatabaseIntegration();
  });

  it("rollback 181 aborts when STANDARD_TRIAL contract rows exist", async () => {
  const trialTerms = await getPool().request().query(`
      SELECT TOP 1 id FROM dbo.billing_subscription_terms WHERE contract_kind = N'STANDARD_TRIAL'
    `);
    assert.ok(trialTerms.recordset[0], "fixture expects at least one STANDARD_TRIAL term");
    await assert.rejects(
      () => applySqlScriptInTransaction(getPool(), readRollback("181_billing_subscription_term_contract_kind_rollback.sql")),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /50181|contract_kind|Rollback blocked/i);
        return true;
      },
    );
  });

  it("rollback 182 aborts when FREE_TRIAL registration requests exist", async () => {
    const offer = await resolveConfiguredPublicTrialOffer();
    const suffix = randomUUID().slice(0, 8);
    const key = `din584-rb182-${suffix}`.padEnd(12, "0");
    const email = `din584.rb182.${suffix}@test.local`;
    const digest = computePublicTrialRegistrationDigest({
      companyName: `DIN584 Rollback182 ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      taxIdNormalized: String(Date.now()).padStart(11, "0").slice(-11),
      ownerName: "Owner",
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
    await companyRegistrationRequestRepository.createTrialPending({
      companyName: `DIN584 Rollback182 ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      ownerName: "Owner",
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
      requestDigest: digest,
      taxIdNormalized: String(Date.now() + 1).padStart(11, "0").slice(-11),
      ownerPasswordHash: null,
      emailVerificationTokenHash: hashTrialVerificationToken(randomBytes(32).toString("base64url")),
      verificationTokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      offerValidatedAt: offer.validatedAt,
    });

    await assert.rejects(
      () => applySqlScriptInTransaction(getPool(), readRollback("182_company_registration_trial_flow_rollback.sql")),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /50182|trial registration|Rollback blocked/i);
        return true;
      },
    );
  });

  it("rollback 183 aborts when STANDARD_TRIAL terms exist", async () => {
    await assert.rejects(
      () => applySqlScriptInTransaction(getPool(), readRollback("183_billing_trial_contract_constraints_rollback.sql")),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /50183|STANDARD_TRIAL|Rollback blocked/i);
        return true;
      },
    );
  });

  it("rollback 184 aborts when permanent exemption revocations exist", async () => {
    const pool = getPool();
    const table = await pool.request().query(`
      SELECT OBJECT_ID(N'dbo.billing_company_permanent_exemption_revocations', N'U') AS object_id
    `);
    if (!table.recordset[0]?.object_id) {
      return;
    }
    const rows = await pool.request().query(`
      SELECT TOP 1 id FROM dbo.billing_company_permanent_exemption_revocations
    `);
    if (!rows.recordset[0]) {
      return;
    }
    await assert.rejects(
      () =>
        applySqlScriptInTransaction(
          pool,
          readRollback("184_billing_permanent_exemption_revocations_rollback.sql"),
        ),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /50184|revocations|Rollback blocked/i);
        return true;
      },
    );
  });
});