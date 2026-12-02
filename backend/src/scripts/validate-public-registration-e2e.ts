/**
 * Local E2E validator — simulated public checkout → email confirm → login.
 * Usage: npx tsx --import ./src/test-helpers/preload-test-env.ts src/scripts/validate-public-registration-e2e.ts
 */
import { connectDatabase } from "../database/connection";
import { publicCompanyRegistrationCheckoutService } from "../services/companies/public-company-registration-checkout.service";
import { publicCommercialOfferValidator } from "../utils/billing/public-commercial-offer";
import { userInvitationRepository } from "../repositories/identity/user-invitation.repository";
import { userInvitationService } from "../services/identity/user-invitation.service";
import { authService } from "../services/identity/auth.service";
import { userCompanyMembershipRepository } from "../repositories/companies/user-company-membership.repository";

const password = "E2E-Password-12";
const suffix = Date.now();

void (async () => {
  await connectDatabase();
  const { publicCommercialCatalogService } = await import(
    "../services/billing/public-commercial-catalog.service"
  );
  const payload = await publicCommercialCatalogService.getPublicCatalog();
  const plan = payload.plans.find(
    (row) => row.offerKind === "STANDARD" && row.planKind === "STANDARD" && row.tiers.length > 0,
  );
  if (!plan) {
    throw new Error("No STANDARD public plan available for E2E");
  }
  const tier = plan.tiers[0]!;
  const price = tier.priceOptions[0];
  if (!price) {
    throw new Error("No public price for E2E");
  }

  const offer = await publicCommercialOfferValidator.validatePublicCommercialOfferSelection({
    billingPlanId: plan.planId,
    billingPlanTierId: tier.tierId,
    billingPlanPriceId: price.priceId,
  });

  const email = `e2e.public.${suffix}@yopmail.com`;
  const companyName = `E2E Public ${suffix}`;

  const checkout = await publicCompanyRegistrationCheckoutService.checkout({
    registrationRequestKey: `e2e-key-${suffix}`.padEnd(12, "0"),
    company: { name: companyName, defaultTimezone: "America/Argentina/Buenos_Aires" },
    owner: {
      name: "E2E Owner",
      email,
      password,
      passwordConfirmation: password,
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
  });

  if (checkout.status !== "ACTIVATED" || !checkout.companyId || !checkout.ownerInvitationId) {
    throw new Error(`Checkout failed: ${JSON.stringify(checkout)}`);
  }

  const invitation = await userInvitationRepository.findById(checkout.ownerInvitationId);
  if (!invitation) {
    throw new Error("Owner invitation missing after checkout");
  }

  const { generateInvitationToken, hashInvitationToken } = await import(
    "../utils/identity/invitation-token"
  );

  const forcedToken = generateInvitationToken();
  const forcedHash = hashInvitationToken(forcedToken);
  const replaced = await userInvitationRepository.replaceTokenIfVersion(
    invitation.id,
    invitation.tokenVersion,
    forcedHash,
    new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    "RESEND",
  );
  if (!replaced) {
    throw new Error("Could not rotate invitation token for E2E accept");
  }

  await userInvitationService.accept({ rawToken: forcedToken });
  const login = await authService.login(email, password);
  if (login.requiresTwoFactor) {
    throw new Error("Unexpected 2FA for new E2E user");
  }
  const membership = await userCompanyMembershipRepository.findMembership(
    login.user.id,
    checkout.companyId,
  );
  if (!membership || membership.status !== "ACTIVE" || membership.role !== "OWNER") {
    throw new Error(`Membership missing or invalid: ${JSON.stringify(membership)}`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        email,
        companyId: checkout.companyId,
        userId: login.user.id,
        membershipRole: membership.role,
      },
      null,
      2,
    ),
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});