import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { BILLING_LAUNCH_TIER_CODE } from "../../constants/billing-launch-plan";
import { BILLING_TRIAL_PLAN_CODE } from "../../constants/billing-trial";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { billingPlanPriceRepository } from "../../repositories/billing/billing-plan-price.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../billing/billing-commercial-promotion-argentina-2027.fixture";
import { AppError } from "../../errors/app-error";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { publicCommercialPromotionService } from "../billing/public-commercial-promotion.service";
import { publicCompanyRegistrationPromotionService } from "./public-company-registration-promotion.service";
import { env } from "../../config/env";
import { publicPromotionRegistrationReadiness, publicTrialRegistrationReadiness } from "../../config/public-trial-registration-readiness";
import { computePublicPromotionRegistrationDigest } from "../../utils/companies/public-promotion-registration-idempotency";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import type { CompanyRegistrationRequest } from "../../types/company-registration-request";
import { formatCuitDisplay } from "../../utils/companies/argentina-cuit";
import { assertPromotionRegistrationOfferMatchesActive } from "../../utils/companies/public-promotion-registration-offer-match";

const buildValidCuitDisplay = (dniSerial: number): string => {
  const multipliers = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;
  const dni = String(dniSerial).padStart(8, "0").slice(-8);
  const body = `30${dni}`;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(body[i]) * multipliers[i]!;
  }
  const mod = sum % 11;
  const check = mod === 0 ? 0 : mod === 1 ? 9 : 11 - mod;
  return formatCuitDisplay(`${body}${check}`);
};

setupUnitTestEnv();

const baseExisting = (): CompanyRegistrationRequest => ({
  id: "11111111-1111-1111-1111-111111111111",
  status: "PENDING_EMAIL_VERIFICATION",
  registrationFlow: "COMMERCIAL_PROMOTION",
  companyName: "Acme Promo",
  defaultTimezone: "America/Argentina/Buenos_Aires",
  ownerName: "Owner One",
  ownerEmailNormalized: "owner@test.local",
  billingPlanId: "22222222-2222-2222-2222-222222222222",
  billingPlanTierId: "33333333-3333-3333-3333-333333333333",
  billingPlanPriceId: "44444444-4444-4444-4444-444444444444",
  agreedAmount: "300",
  currency: "USD",
  billingPeriod: "MONTHLY",
  priceKind: "REGULAR",
  seatMin: 1,
  seatMax: 12,
  commercialSnapshot: JSON.stringify({
    promotionId: "55555555-5555-5555-5555-555555555555",
    promotionCode: "PROMO_TEST",
  }),
  idempotencyKey: "idem-key-123456",
  requestDigest: "",
  simulationOutcome: null,
  companyId: null,
  billingSubscriptionId: null,
  taxIdNormalized: null,
  emailVerifiedAt: null,
  trialProvisionedAt: null,
  offerValidatedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

const withDigest = (row: CompanyRegistrationRequest): CompanyRegistrationRequest => ({
  ...row,
  requestDigest: computePublicPromotionRegistrationDigest({
    promotionId: "55555555-5555-5555-5555-555555555555",
    promotionCode: "PROMO_TEST",
    companyName: row.companyName,
    defaultTimezone: row.defaultTimezone,
    taxIdNormalized: row.taxIdNormalized ?? "",
    ownerName: row.ownerName,
    ownerEmail: row.ownerEmailNormalized,
    billingPlanId: row.billingPlanId,
    billingPlanTierId: row.billingPlanTierId,
    billingPlanPriceId: row.billingPlanPriceId,
    amount: row.agreedAmount,
    currency: row.currency,
    billingPeriod: row.billingPeriod,
    priceKind: row.priceKind,
    seatMin: row.seatMin,
    seatMax: row.seatMax,
  }),
});

const promotionInput = {
  promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
  registrationRequestKey: "promo-registration-key",
  company: { name: "Acme Promo", defaultTimezone: "America/Argentina/Buenos_Aires" },
  owner: { name: "Promo Owner", email: "owner@test.local" },
  companyWebsite: "",
};

const mockOperationalRegistration = (overrides: Partial<typeof env> = {}) => {
  Object.assign(env, {
    PUBLIC_TRIAL_REGISTRATION_ENABLED: true,
    PUBLIC_TRIAL_VERIFICATION_BASE_URL: "https://app.test.local",
    EMAIL_TRANSPORT: "console",
    PUBLIC_REGISTRATION_ACTOR_USER_ID: undefined,
    ...overrides,
  });
  mock.method(userRepository, "findFirstActivePlatformAdmin", async () => ({ id: "platform-admin" }));
};

const mockPromotionCatalog = (seatMax: number | null, isActive = true) => {
  const promotion = {
    id: "promotion-id",
    promotionCode: promotionInput.promotionCode,
    displayName: "Argentina Launch",
    description: null,
    status: "ACTIVE",
    adhesionOpensAt: null,
    adhesionClosesAt: null,
    billingPlanId: "launch-plan",
    referenceCurrency: "USD",
    referenceMonthlyAmount: "300",
    termsVersion: "AR-2027-v1",
    cancellationPolicyJson: JSON.stringify({ kind: "NONE" }),
    publicWebsiteEnabled: true,
  };
  mock.method(billingCommercialPromotionRepository, "listPublicWebsiteEligible", async () => [promotion]);
  mock.method(billingCommercialPromotionRepository, "findByCode", async () => promotion);
  mock.method(billingCommercialPromotionRepository, "listStages", async () => ARGENTINA_LAUNCH_2027_FIXTURE.stages);
  mock.method(billingPlanRepository, "findById", async () => ({
    id: promotion.billingPlanId,
    displayName: "Plan lanzamiento",
    isActive,
  }));
  mock.method(billingPlanTierRepository, "listByPlanId", async () => [{
    id: "launch-tier",
    tierCode: BILLING_LAUNCH_TIER_CODE,
    displayName: "Lanzamiento",
    isActive: true,
    seatMin: 1,
    seatMax,
  }]);
  mock.method(billingPlanPriceRepository, "findActiveAt", async () => ({ id: "launch-price" }));
  mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => null);
  mock.method(companyRegistrationRequestRepository, "setMarketingAttributionIfEmpty", async () => true);
};

describe("publicCompanyRegistrationPromotionService", () => {
  const originalEnv = { ...env };

  afterEach(() => {
    Object.assign(env, originalEnv);
    mock.reset();
  });

  for (const seatMax of [null, 40]) {
    it(`offers and submits a promotion with an inactive trial plan and seatMax=${seatMax}`, async () => {
      mockOperationalRegistration();
      mockPromotionCatalog(seatMax);
      const findTrial = mock.method(billingPlanRepository, "findByCode", async (code: string) => {
        assert.equal(code, BILLING_TRIAL_PLAN_CODE);
        return { isActive: false };
      });
      mock.method(userRepository, "findByEmail", async () => null);
      mock.method(console, "info", () => {});
      const create = mock.method(
        companyRegistrationRequestRepository,
        "createCommercialPromotionPending",
        async (input: Parameters<typeof companyRegistrationRequestRepository.createCommercialPromotionPending>[0]) => {
          assert.equal(input.seatMax, seatMax);
          assert.equal(input.billingPlanId, "launch-plan");
          return { id: "pending-promotion" };
        },
      );

      const offer = await publicCompanyRegistrationPromotionService.getOffer(promotionInput.promotionCode);
      assert.equal(offer.seatMax, seatMax);
      const registration = await publicCompanyRegistrationPromotionService.submitRegistration(promotionInput);
      assert.equal(registration.status, "PENDING_EMAIL_VERIFICATION");
      assert.equal(registration.requestId, "pending-promotion");
      assert.equal(create.mock.callCount(), 1);
      assert.equal(findTrial.mock.callCount(), 0);
      assert.deepEqual(await publicTrialRegistrationReadiness.assess(), {
        ready: false,
        blockers: ["TRIAL_OFFER_NOT_CONFIGURED"],
      });
      assert.equal(findTrial.mock.callCount(), 1);
    });
  }

  for (const blocker of ["smtp", "verification URL", "platform admin", "associated plan"]) {
    it(`rejects offer and submission when ${blocker} is unavailable`, async () => {
      mockOperationalRegistration({
        ...(blocker === "smtp" && { EMAIL_TRANSPORT: "smtp" }),
        ...(blocker === "verification URL" && { PUBLIC_TRIAL_VERIFICATION_BASE_URL: undefined }),
      });
      mockPromotionCatalog(null, blocker !== "associated plan");
      if (blocker === "smtp") {
        env.SMTP_HOST = undefined;
      }
      if (blocker === "platform admin") {
        mock.method(userRepository, "findFirstActivePlatformAdmin", async () => null);
      }

      const expected = {
        statusCode: 503,
        code: blocker === "associated plan"
          ? "PUBLIC_PROMOTION_OFFER_UNAVAILABLE"
          : "PUBLIC_PROMOTION_REGISTRATION_UNAVAILABLE",
      };
      await assert.rejects(publicCompanyRegistrationPromotionService.getOffer(promotionInput.promotionCode), expected);
      await assert.rejects(publicCompanyRegistrationPromotionService.submitRegistration(promotionInput), expected);
    });
  }

  it("continúa el alta si falla la persistencia de atribución", async () => {
    mockOperationalRegistration();
    mockPromotionCatalog(null);
    mock.method(userRepository, "findByEmail", async () => null);
    mock.method(console, "info", () => {});
    mock.method(companyRegistrationRequestRepository, "createCommercialPromotionPending", async () => ({
      id: "pending-promotion",
    }));
    mock.method(companyRegistrationRequestRepository, "setMarketingAttributionIfEmpty", async () => {
      throw new Error("column missing");
    });

    const registration = await publicCompanyRegistrationPromotionService.submitRegistration({
      ...promotionInput,
      attribution: { utm_source: "google" },
    });
    assert.equal(registration.status, "PENDING_EMAIL_VERIFICATION");
  });

  it("persiste atribución saneada en solicitudes nuevas", async () => {
    mockOperationalRegistration();
    mockPromotionCatalog(null);
    mock.method(userRepository, "findByEmail", async () => null);
    mock.method(console, "info", () => {});
    mock.method(companyRegistrationRequestRepository, "createCommercialPromotionPending", async () => ({
      id: "pending-promotion",
    }));
    const persist = mock.method(
      companyRegistrationRequestRepository,
      "setMarketingAttributionIfEmpty",
      async () => true,
    );

    await publicCompanyRegistrationPromotionService.submitRegistration({
      ...promotionInput,
      attribution: {
        utm_source: "google",
        utm_medium: "cpc",
        cta_origin: "launch_campaign",
        signup_landing_path: "/",
      },
    });
    assert.equal(persist.mock.callCount(), 1);
    const [, json] = persist.mock.calls[0]!.arguments;
    assert.match(String(json), /signup_source/);
    assert.match(String(json), /launch_campaign/);
  });

  it("does not send email when promotion token rotation fails", async () => {
    mock.method(publicPromotionRegistrationReadiness, "assess", async () => ({ ready: true }));
    mock.method(companyRegistrationRequestRepository, "findPendingPromotionByOwnerEmail", async () => ({
      id: "11111111-1111-1111-1111-111111111111",
      commercialSnapshot: JSON.stringify({ promotionId: "p", promotionCode: "PROMO" }),
      ownerEmailNormalized: "owner@test.local",
    }));
    mock.method(companyRegistrationRequestRepository, "rotatePromotionVerificationToken", async () => false);

    const result = await publicCompanyRegistrationPromotionService.resendVerification({
      email: "owner@test.local",
    });
    assert.equal(result.message.length > 0, true);
  });

  it("rejects idempotent submit when payload fields change with the same key", async () => {
    mock.method(publicPromotionRegistrationReadiness, "assess", async () => ({ ready: true }));
    const existing = withDigest(baseExisting());
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => existing);
    const rotate = mock.fn(async () => true);
    mock.method(companyRegistrationRequestRepository, "rotatePromotionVerificationToken", rotate);
    mock.method(publicCommercialPromotionService, "resolveForPublicRegistration", async () => {
      throw new Error("must not re-query offer on idempotent replay");
    });
    env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";

    const baseInput = {
      registrationRequestKey: existing.idempotencyKey,
      promotionCode: "PROMO_TEST",
      company: {
        name: existing.companyName,
        defaultTimezone: existing.defaultTimezone,
      },
      owner: { name: existing.ownerName, email: existing.ownerEmailNormalized },
      companyWebsite: "",
    };

    await publicCompanyRegistrationPromotionService.submitRegistration(baseInput);
    assert.equal(rotate.mock.calls.length, 1);

    const variants = [
      {
        ...baseInput,
        owner: { ...baseInput.owner, email: "other@test.local" },
      },
      {
        ...baseInput,
        company: { ...baseInput.company, name: "Other Co" },
      },
      {
        ...baseInput,
        owner: { ...baseInput.owner, name: "Other Owner" },
      },
      {
        ...baseInput,
        promotionCode: "OTHER_PROMO",
      },
    ];

    for (const variant of variants) {
      await assert.rejects(
        () => publicCompanyRegistrationPromotionService.submitRegistration(variant),
        (error: unknown) => (error as AppError).code === "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
      );
    }
    assert.equal(rotate.mock.calls.length, 1);
  });

  it("rejects verification when stored currency or amount no longer matches promotion", () => {
    assert.throws(
      () =>
        assertPromotionRegistrationOfferMatchesActive({
          storedCurrency: "USD",
          storedAgreedAmount: "300",
          activeReferenceCurrency: "ARS",
          activeReferenceMonthlyAmount: "500000",
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_OFFER_MISMATCH",
    );
    assert.throws(
      () =>
        assertPromotionRegistrationOfferMatchesActive({
          storedCurrency: "ARS",
          storedAgreedAmount: "300",
          activeReferenceCurrency: "ARS",
          activeReferenceMonthlyAmount: "500000",
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_PROMOTION_OFFER_MISMATCH",
    );
    assert.doesNotThrow(() =>
      assertPromotionRegistrationOfferMatchesActive({
        storedCurrency: "ARS",
        storedAgreedAmount: "500000.000000",
        activeReferenceCurrency: "ARS",
        activeReferenceMonthlyAmount: "500000",
      }),
    );
  });

  it("rejects idempotent submit when CUIT changes with the same key", async () => {
    mock.method(publicPromotionRegistrationReadiness, "assess", async () => ({ ready: true }));
    env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    const storedCuit = buildValidCuitDisplay(12345).replace(/\D/g, "");
    const existing = withDigest({
      ...baseExisting(),
      taxIdNormalized: storedCuit,
    });
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => existing);
    const baseInput = {
      registrationRequestKey: existing.idempotencyKey,
      promotionCode: "PROMO_TEST",
      company: {
        name: existing.companyName,
        defaultTimezone: existing.defaultTimezone,
        taxId: formatCuitDisplay(storedCuit),
      },
      owner: { name: existing.ownerName, email: existing.ownerEmailNormalized },
      companyWebsite: "",
    };
    await assert.rejects(
      () =>
        publicCompanyRegistrationPromotionService.submitRegistration({
          ...baseInput,
          company: { ...baseInput.company, taxId: buildValidCuitDisplay(67890) },
        }),
      (error: unknown) => (error as AppError).code === "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
    );
  });
});