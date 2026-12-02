/**
 * DIN-465 R2 — disposable SQL proof of public registration checkout (no real email/WhatsApp charges).
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import sql from "mssql";
import { connectDatabase, closeDatabase, getPool } from "../../database/connection";
import { publicCommercialCheckoutConfig } from "../../config/public-commercial-checkout";
import { publicCompanyRegistrationCheckoutService } from "./public-company-registration-checkout.service";
import { publicCommercialOfferValidator } from "../../utils/billing/public-commercial-offer";
import { billingNegotiatedContractService } from "../billing/billing-negotiated-contract.service";
import { AppError } from "../../errors/app-error";
import { userInvitationRepository } from "../../repositories/identity/user-invitation.repository";
import { userInvitationService } from "../identity/user-invitation.service";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { seedBillingLaunchPlan } from "../billing/billing-launch-plan.seed";
import type { PublicCompanyRegistrationCheckoutInput } from "../../schemas/public-company-registration.schema";

describeDatabaseIntegration("public company registration e2e (SQL)", () => {
  before(async () => {
    await setupDatabaseIntegration();
    await connectDatabase();
    const seeded = await seedBillingLaunchPlan();
    const { billingPlanRepository } = await import("../../repositories/billing/billing-plan.repository");
    await billingPlanRepository.updateMetadata(seeded.planId, {
      isActive: true,
      isPublicForNewSubscription: true,
    });
    if (!publicCommercialCheckoutConfig.isSimulationEnabled()) {
      throw new Error("Public checkout simulation must be enabled for integration E2E");
    }
  });

  after(async () => {
    await closeDatabase();
    await teardownDatabaseIntegration();
  });

  const buildValidatedOffer = async () => {
    const { publicCommercialCatalogService } = await import("../billing/public-commercial-catalog.service");
    const payload = await publicCommercialCatalogService.getPublicCatalog();
    const plan = payload.plans.find(
      (row) => row.offerKind === "STANDARD" && row.planKind === "STANDARD" && row.tiers.length > 0,
    );
    assert.ok(plan);
    const tier = plan.tiers[0]!;
    const price = tier.priceOptions[0];
    assert.ok(price);
    const offer = await publicCommercialOfferValidator.validatePublicCommercialOfferSelection({
      billingPlanId: plan.planId,
      billingPlanTierId: tier.tierId,
      billingPlanPriceId: price.priceId,
    });
    return { offer, suffix: Date.now() };
  };

  const buildCheckoutInput = (
    offer: Awaited<ReturnType<typeof buildValidatedOffer>>["offer"],
    suffix: number,
    registrationRequestKey: string,
    overrides?: Partial<PublicCompanyRegistrationCheckoutInput>,
  ): PublicCompanyRegistrationCheckoutInput => {
    const email = `din465.e2e.${suffix}@test.local`;
    return {
      registrationRequestKey,
      company: { name: `DIN465 E2E ${suffix}`, defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: {
        name: "E2E Owner",
        email,
        password: "E2E-Password-12",
        passwordConfirmation: "E2E-Password-12",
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
      simulationOutcome: "APPROVED",
      companyWebsite: "",
      ...overrides,
    };
  };

  it("checkout simulation creates company, subscription, and owner invitation", async () => {
    const { offer, suffix } = await buildValidatedOffer();
    const key = `din465-key-${suffix}`.padEnd(12, "0");
    const checkout = await publicCompanyRegistrationCheckoutService.checkout(buildCheckoutInput(offer, suffix, key));

    assert.equal(checkout.status, "ACTIVATED");
    assert.ok(checkout.companyId);
    const contracts = await billingNegotiatedContractService.getCompanyCommercialContracts(
      checkout.companyId!,
      new Date(),
    );
    assert.ok(contracts.currentSubscription);
    assert.equal(contracts.currentTerms?.agreedAmount, offer.agreedAmount);
    assert.ok(checkout.ownerInvitationId);

    const invitation = await userInvitationRepository.findById(checkout.ownerInvitationId);
    assert.ok(invitation);
    const { generateInvitationToken, hashInvitationToken } = await import("../../utils/identity/invitation-token");
    const forcedToken = generateInvitationToken();
    const forcedHash = hashInvitationToken(forcedToken);
    const replaced = await userInvitationRepository.replaceTokenIfVersion(
      invitation.id,
      invitation.tokenVersion,
      forcedHash,
      new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      "RESEND",
    );
    assert.ok(replaced);
    const accept = await userInvitationService.accept({ rawToken: forcedToken });
    assert.ok(accept.data.userId);
    const membership = await userCompanyMembershipRepository.findMembership(
      accept.data.userId,
      checkout.companyId!,
    );
    assert.equal(membership?.role, "OWNER");
    assert.equal(membership?.status, "ACTIVE");
  });

  it("replays idempotent checkout without duplicate companies or invitations", async () => {
    const { offer, suffix } = await buildValidatedOffer();
    const key = `din465-replay-${suffix}`.padEnd(12, "0");
    const input = buildCheckoutInput(offer, suffix, key);
    const first = await publicCompanyRegistrationCheckoutService.checkout(input);
    const second = await publicCompanyRegistrationCheckoutService.checkout(input);
    assert.equal(first.requestId, second.requestId);
    assert.equal(first.companyId, second.companyId);

    const counts = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, first.companyId)
      .input("key", sql.NVarChar(128), key)
      .query(`
        SELECT
          (SELECT COUNT(*) FROM dbo.companies WHERE id = @companyId) AS companies,
          (SELECT COUNT(*) FROM dbo.billing_subscriptions WHERE company_id = @companyId) AS subscriptions,
          (SELECT COUNT(*) FROM dbo.user_invitations WHERE company_id = @companyId) AS invitations,
          (SELECT COUNT(*) FROM dbo.company_registration_requests WHERE idempotency_key = @key) AS requests
      `);
    const row = counts.recordset[0] as { companies: number; subscriptions: number; invitations: number; requests: number };
    assert.equal(Number(row.companies), 1);
    assert.equal(Number(row.subscriptions), 1);
    assert.equal(Number(row.invitations), 1);
    assert.equal(Number(row.requests), 1);
  });

  it("rejects stale confirmed commercial review on checkout", async () => {
    const { offer, suffix } = await buildValidatedOffer();
    const key = `din465-stale-${suffix}`.padEnd(12, "0");
    const input = buildCheckoutInput(offer, suffix, key);
    input.confirmedCommercialReview = {
      ...input.confirmedCommercialReview,
      amount: "1.000000",
    };
    await assert.rejects(
      () => publicCompanyRegistrationCheckoutService.checkout(input),
      (error: unknown) => error instanceof AppError && error.code === "PUBLIC_OFFER_PRICE_CHANGED",
    );
    const orphanCompanies = await getPool()
      .request()
      .input("name", sql.NVarChar(200), input.company.name)
      .query(`SELECT COUNT(*) AS c FROM dbo.companies WHERE name = @name`);
    assert.equal(Number(orphanCompanies.recordset[0]?.c ?? 0), 0);
  });
});