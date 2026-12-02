/**
 * DIN-584 2A — public trial registration (SQL integration).
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, it } from "node:test";
import sql from "mssql";
import { connectDatabase, closeDatabase, getPool } from "../../database/connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { deleteCompanyCascade } from "../../test-helpers/integration-cleanup";
import { seedBillingTrialPlan } from "../billing/billing-trial-plan.seed";
import { publicCompanyRegistrationTrialService } from "./public-company-registration-trial.service";
import { publicTrialOfferValidator } from "../../utils/billing/public-trial-offer";
import {
  computePublicTrialRegistrationDigest,
  hashTrialVerificationToken,
} from "../../utils/companies/public-trial-registration-idempotency";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { billingPolicyService } from "../billing/billing-policy.service";
import { hashPassword } from "../../utils/password";
import { userRepository } from "../../repositories/identity/user.repository";
import { formatCuitDisplay } from "../../utils/companies/argentina-cuit";
import type { SubmitPublicTrialRegistrationInput } from "../../schemas/public-company-registration-trial.schema";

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

describeDatabaseIntegration("public company registration trial (SQL)", () => {
  const createdCompanyIds: string[] = [];

  before(async () => {
    process.env.PUBLIC_TRIAL_REGISTRATION_ENABLED = "true";
    await setupDatabaseIntegration();
    await connectDatabase();
    await seedBillingTrialPlan();
  });

  after(async () => {
    try {
      for (const companyId of [...createdCompanyIds].reverse()) {
        await deleteCompanyCascade(companyId);
      }
    } finally {
      await closeDatabase();
      await teardownDatabaseIntegration();
      delete process.env.PUBLIC_TRIAL_REGISTRATION_ENABLED;
    }
  });

  const buildOffer = async () => {
    const seeded = await seedBillingTrialPlan();
    const offer = await publicTrialOfferValidator.validatePublicTrialOfferSelection({
      billingPlanId: seeded.planId,
      billingPlanTierId: seeded.tierId,
      billingPlanPriceId: seeded.priceId,
    });
    return { offer, seeded };
  };

  const buildSubmitInput = (
    suffix: number,
    offer: Awaited<ReturnType<typeof buildOffer>>["offer"],
    registrationRequestKey: string,
  ): SubmitPublicTrialRegistrationInput => {
    const email = `din584.trial.${suffix}@test.local`;
    return {
      registrationRequestKey,
      company: {
        name: `DIN584 Trial ${suffix}`,
        defaultTimezone: "America/Argentina/Buenos_Aires",
        taxId: "20-44159827-1",
      },
      owner: {
        name: "Trial Owner",
        email,
        password: "Trial-Password-12",
        passwordConfirmation: "Trial-Password-12",
      },
      commercialSelection: {
        billingPlanId: offer.billingPlanId,
        billingPlanTierId: offer.billingPlanTierId,
        billingPlanPriceId: offer.billingPlanPriceId,
      },
      confirmedCommercialReview: {
        billingPlanId: offer.billingPlanId,
        billingPlanTierId: offer.billingPlanTierId,
        billingPlanPriceId: offer.billingPlanPriceId,
        amount: offer.agreedAmount,
        currency: offer.currency,
        billingPeriod: offer.billingPeriod,
        priceKind: offer.priceKind,
        seatMin: offer.seatMin,
        seatMax: offer.seatMax,
        validatedAt: offer.validatedAt.toISOString(),
      },
      companyWebsite: "",
    };
  };

  it("submit leaves request pending without provisioning", async () => {
    const suffix = Date.now();
    const key = `din584-submit-${suffix}`.padEnd(12, "0");
    const { offer } = await buildOffer();
    const input = buildSubmitInput(suffix, offer, key);
    input.company.taxId = buildValidCuit(suffix);
    const submitted = await publicCompanyRegistrationTrialService.submitRegistration(input);
    assert.equal(submitted.status, "PENDING_EMAIL_VERIFICATION");
    const row = await companyRegistrationRequestRepository.findByIdempotencyKey(key);
    assert.ok(row);
    assert.equal(row.status, "PENDING_EMAIL_VERIFICATION");
    assert.equal(row.companyId, null);
    assert.equal(row.trialProvisionedAt, null);
  });

  it("verify provisions company, owner, and STANDARD_TRIAL term", async () => {
    const suffix = Date.now() + 1;
    const key = `din584-verify-${suffix}`.padEnd(12, "0");
    const { offer } = await buildOffer();
    const email = `din584.verify.${suffix}@test.local`;
    const taxId = "20-44159827-1";
    const verificationToken = randomBytes(32).toString("base64url");
    const tokenHash = hashTrialVerificationToken(verificationToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const requestDigest = computePublicTrialRegistrationDigest({
      companyName: `DIN584 Verify ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      taxIdNormalized: taxId.replace(/\D/g, ""),
      ownerName: "Verify Owner",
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
      companyName: `DIN584 Verify ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      ownerName: "Verify Owner",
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
      taxIdNormalized: taxId.replace(/\D/g, ""),
      ownerPasswordHash: await hashPassword("Trial-Password-12"),
      emailVerificationTokenHash: tokenHash,
      verificationTokenExpiresAt: expiresAt,
      offerValidatedAt: offer.validatedAt,
    });

    const activated = await publicCompanyRegistrationTrialService.verifyAndProvision({
      verificationToken,
      registrationRequestId: created.id,
    });
    assert.equal(activated.status, "ACTIVATED");
    assert.ok(activated.companyId);
    createdCompanyIds.push(activated.companyId!);

    const owner = await userRepository.findByEmail(email);
    assert.ok(owner);

    const termRow = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, activated.companyId!)
      .query(`
        SELECT TOP 1 t.contract_kind, t.effective_to
        FROM dbo.billing_subscription_terms t
        INNER JOIN dbo.billing_subscriptions s ON s.id = t.billing_subscription_id
        WHERE s.company_id = @companyId
        ORDER BY t.effective_from DESC
      `);
    assert.equal(String(termRow.recordset[0].contract_kind), "STANDARD_TRIAL");
    assert.ok(termRow.recordset[0].effective_to);

    const policy = await billingPolicyService.getCompanyBillingPolicy(activated.companyId!);
    assert.equal(policy.commercialModality, "TRIAL");

    const replay = await publicCompanyRegistrationTrialService.verifyAndProvision({
      verificationToken,
      registrationRequestId: created.id,
    });
    assert.equal(replay.status, "ACTIVATED");
    assert.equal(replay.companyId, activated.companyId);
  });
});