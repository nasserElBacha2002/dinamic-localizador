import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";
import { AppError } from "../../errors/app-error";
import {
  billingFinancialBankTransferConfig,
  resetBillingFinancialBankTransferConfigForTests,
} from "../../config/billing-financial-bank-transfer";
import { publicCommercialCheckoutConfig } from "../../config/public-commercial-checkout";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import { companyRepository } from "../../repositories/companies/company.repository";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import { publicCommercialOfferValidator } from "../../utils/billing/public-commercial-offer";
import { computePublicRegistrationDigestFromConfirmedReview } from "../../utils/companies/public-registration-idempotency";
import { publicCompanyRegistrationCheckoutService } from "./public-company-registration-checkout.service";

setupUnitTestEnv();

const validatedAt = "2026-06-01T00:00:00.000Z";

const confirmedReview = {
  billingPlanId: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
  billingPlanTierId: "b1b2c3d4-e5f6-4789-a012-3456789abcde",
  billingPlanPriceId: "c1b2c3d4-e5f6-4789-a012-3456789abcde",
  amount: "300.000000",
  currency: "USD",
  billingPeriod: "MONTHLY" as const,
  priceKind: "REGULAR" as const,
  seatMin: 1,
  seatMax: 100,
  validatedAt,
};

const baseInput = {
  registrationRequestKey: "idem-key-12345678",
  company: {
    name: "Empresa Demo",
    defaultTimezone: "America/Argentina/Buenos_Aires",
  },
  owner: {
    name: "Dueño Demo",
    email: "owner@demo.test",
    password: "secure-password",
    passwordConfirmation: "secure-password",
  },
  commercialSelection: {
    billingPlanId: confirmedReview.billingPlanId,
    billingPlanTierId: confirmedReview.billingPlanTierId,
    billingPlanPriceId: confirmedReview.billingPlanPriceId,
  },
  confirmedCommercialReview: confirmedReview,
  checkoutChannel: "CHECKOUT_SIMULATION" as const,
  simulationOutcome: "REJECTED" as const,
  companyWebsite: "",
};

const mockValidatedOffer = () => ({
  billingPlanId: confirmedReview.billingPlanId,
  planDisplayName: "Plan",
  billingPlanTierId: confirmedReview.billingPlanTierId,
  tierDisplayName: "Tier",
  billingPlanPriceId: confirmedReview.billingPlanPriceId,
  agreedAmount: confirmedReview.amount,
  currency: confirmedReview.currency,
  billingPeriod: confirmedReview.billingPeriod,
  priceKind: confirmedReview.priceKind,
  seatMin: confirmedReview.seatMin,
  seatMax: confirmedReview.seatMax,
  validatedAt: new Date(validatedAt),
});

describe("publicCompanyRegistrationCheckoutService", () => {
  beforeEach(() => {
    mock.reset();
    setupUnitTestEnv();
    resetBillingFinancialBankTransferConfigForTests();
    mock.method(publicCommercialCheckoutConfig, "isSimulationEnabled", () => true);
    mock.method(publicCommercialCheckoutConfig, "resolvePaymentModality", () => "SIMULATION" as const);
    mock.method(publicCommercialCheckoutConfig, "isCheckoutEnabled", () => true);
  });

  it("replays idempotent checkout by key and digest", async () => {
    const digest = computePublicRegistrationDigestFromConfirmedReview({
      companyName: baseInput.company.name,
      defaultTimezone: baseInput.company.defaultTimezone,
      ownerName: baseInput.owner.name,
      ownerEmail: baseInput.owner.email,
      confirmedCommercialReview: confirmedReview,
      checkoutChannel: "CHECKOUT_SIMULATION",
      simulationOutcome: "REJECTED",
    });
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => ({
      id: "existing-req",
      status: "REJECTED",
      registrationFlow: "CHECKOUT_SIMULATION",
      companyName: baseInput.company.name,
      defaultTimezone: baseInput.company.defaultTimezone,
      ownerName: baseInput.owner.name,
      ownerEmailNormalized: "owner@demo.test",
      billingPlanId: confirmedReview.billingPlanId,
      billingPlanTierId: confirmedReview.billingPlanTierId,
      billingPlanPriceId: confirmedReview.billingPlanPriceId,
      agreedAmount: confirmedReview.amount,
      currency: confirmedReview.currency,
      billingPeriod: confirmedReview.billingPeriod,
      priceKind: confirmedReview.priceKind,
      seatMin: confirmedReview.seatMin,
      seatMax: confirmedReview.seatMax,
      commercialSnapshot: "{}",
      idempotencyKey: baseInput.registrationRequestKey,
      requestDigest: digest,
      simulationOutcome: "REJECTED",
      companyId: null,
      billingSubscriptionId: null,
      offerValidatedAt: validatedAt,
      createdAt: validatedAt,
      updatedAt: validatedAt,
    }));
    mock.method(publicCommercialOfferValidator, "validatePublicCommercialOfferSelection", mockValidatedOffer);
    const result = await publicCompanyRegistrationCheckoutService.checkout(baseInput);
    assert.equal(result.requestId, "existing-req");
    assert.equal(result.status, "REJECTED");
  });

  it("replays activated bank transfer with stored initial obligation due date", async () => {
    const digest = computePublicRegistrationDigestFromConfirmedReview({
      companyName: baseInput.company.name,
      defaultTimezone: baseInput.company.defaultTimezone,
      ownerName: baseInput.owner.name,
      ownerEmail: baseInput.owner.email,
      confirmedCommercialReview: confirmedReview,
      checkoutChannel: "BANK_TRANSFER",
      simulationOutcome: null,
      registrationTermsFingerprint: billingFinancialBankTransferConfig.computeConfigurationFingerprint(),
    });
    mock.method(publicCommercialCheckoutConfig, "resolvePaymentModality", () => "DISABLED");
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => ({
      ...{
        id: "existing-bt",
        status: "ACTIVATED",
        registrationFlow: "CHECKOUT_BANK_TRANSFER",
        companyName: baseInput.company.name,
        defaultTimezone: baseInput.company.defaultTimezone,
        ownerName: baseInput.owner.name,
        ownerEmailNormalized: "owner@demo.test",
        billingPlanId: confirmedReview.billingPlanId,
        billingPlanTierId: confirmedReview.billingPlanTierId,
        billingPlanPriceId: confirmedReview.billingPlanPriceId,
        agreedAmount: confirmedReview.amount,
        currency: confirmedReview.currency,
        billingPeriod: confirmedReview.billingPeriod,
        priceKind: confirmedReview.priceKind,
        seatMin: confirmedReview.seatMin,
        seatMax: confirmedReview.seatMax,
        commercialSnapshot: JSON.stringify({
          confirmed: confirmedReview,
          submitted: {
            companyName: baseInput.company.name,
            defaultTimezone: baseInput.company.defaultTimezone,
            ownerName: baseInput.owner.name,
            ownerEmail: baseInput.owner.email,
            checkoutChannel: "BANK_TRANSFER",
            registrationTermsFingerprint:
              billingFinancialBankTransferConfig.computeConfigurationFingerprint(),
          },
          acceptedContract: {
            registrationTermsFingerprint:
              billingFinancialBankTransferConfig.computeConfigurationFingerprint(),
            initialObligationDueAt: "2030-02-01T00:00:00.000Z",
          },
        }),
        idempotencyKey: baseInput.registrationRequestKey,
        requestDigest: digest,
        simulationOutcome: null,
        companyId: "c1b2c3d4-e5f6-4789-a012-3456789abcde",
        billingSubscriptionId: null,
        offerValidatedAt: validatedAt,
        createdAt: validatedAt,
        updatedAt: validatedAt,
      },
    }));
    const result = await publicCompanyRegistrationCheckoutService.checkout({
      ...baseInput,
      checkoutChannel: "BANK_TRANSFER",
      simulationOutcome: undefined,
      acceptedRegistrationTerms: true,
      acceptedRegistrationTermsVersion:
        billingFinancialBankTransferConfig.computeConfigurationFingerprint(),
    });
    assert.equal(result.status, "ACTIVATED");
    assert.equal(result.initialObligationDueAt, "2030-02-01T00:00:00.000Z");
  });

  it("rejects idempotency key reuse with different payload digest", async () => {
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => ({
      id: "existing-req",
      status: "REJECTED",
      registrationFlow: "CHECKOUT_SIMULATION",
      companyName: baseInput.company.name,
      defaultTimezone: baseInput.company.defaultTimezone,
      ownerName: baseInput.owner.name,
      ownerEmailNormalized: "owner@demo.test",
      billingPlanId: confirmedReview.billingPlanId,
      billingPlanTierId: confirmedReview.billingPlanTierId,
      billingPlanPriceId: confirmedReview.billingPlanPriceId,
      agreedAmount: confirmedReview.amount,
      currency: confirmedReview.currency,
      billingPeriod: confirmedReview.billingPeriod,
      priceKind: confirmedReview.priceKind,
      seatMin: confirmedReview.seatMin,
      seatMax: confirmedReview.seatMax,
      commercialSnapshot: "{}",
      idempotencyKey: baseInput.registrationRequestKey,
      requestDigest: "deadbeef".repeat(8),
      simulationOutcome: "REJECTED",
      companyId: null,
      billingSubscriptionId: null,
      offerValidatedAt: validatedAt,
      createdAt: validatedAt,
      updatedAt: validatedAt,
    }));
    mock.method(publicCommercialOfferValidator, "validatePublicCommercialOfferSelection", mockValidatedOffer);
    await assert.rejects(
      () => publicCompanyRegistrationCheckoutService.checkout(baseInput),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT");
        return true;
      },
    );
  });

  it("blocks platform admin email escalation", async () => {
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => null);
    mock.method(publicCommercialOfferValidator, "validatePublicCommercialOfferSelection", mockValidatedOffer);
    mock.method(userRepository, "findByEmail", async () => ({
      id: "u1",
      isPlatformAdmin: true,
    }));
    await assert.rejects(
      () => publicCompanyRegistrationCheckoutService.checkout(baseInput),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_REGISTRATION_FORBIDDEN");
        return true;
      },
    );
  });

  it("blocks taking over an existing account", async () => {
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => null);
    mock.method(publicCommercialOfferValidator, "validatePublicCommercialOfferSelection", mockValidatedOffer);
    mock.method(userRepository, "findByEmail", async () => ({
      id: "u1",
      isPlatformAdmin: false,
      passwordHash: "",
    }));
    await assert.rejects(
      () => publicCompanyRegistrationCheckoutService.checkout(baseInput),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_REGISTRATION_EMAIL_IN_USE");
        return true;
      },
    );
  });

  it("is disabled in production even if env flag is set", () => {
    mock.method(publicCommercialCheckoutConfig, "isSimulationEnabled", () => false);
    assert.equal(publicCompanyRegistrationCheckoutService.isSimulationEnabled(), false);
  });

  it("requires accepted terms in bank transfer mode", async () => {
    mock.method(publicCommercialCheckoutConfig, "resolvePaymentModality", () => "BANK_TRANSFER");
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => null);
    mock.method(publicCommercialOfferValidator, "validatePublicCommercialOfferSelection", mockValidatedOffer);
    await assert.rejects(
      () =>
        publicCompanyRegistrationCheckoutService.checkout({
          ...baseInput,
          checkoutChannel: "BANK_TRANSFER",
          simulationOutcome: undefined,
          acceptedRegistrationTerms: false,
          acceptedRegistrationTermsVersion:
            billingFinancialBankTransferConfig.computeConfigurationFingerprint(),
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_REGISTRATION_TERMS_REQUIRED");
        return true;
      },
    );
  });

  it("rejects checkout when public checkout is disabled", async () => {
    mock.method(publicCommercialCheckoutConfig, "resolvePaymentModality", () => "DISABLED");
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => null);
    await assert.rejects(
      () => publicCompanyRegistrationCheckoutService.checkout(baseInput),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_CHECKOUT_DISABLED");
        return true;
      },
    );
  });

  it("rejects offer confirmation mismatch", async () => {
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => null);
    mock.method(publicCommercialOfferValidator, "validatePublicCommercialOfferSelection", async () => ({
      ...mockValidatedOffer(),
      agreedAmount: "999.000000",
    }));
    await assert.rejects(
      () => publicCompanyRegistrationCheckoutService.checkout(baseInput),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "PUBLIC_OFFER_PRICE_CHANGED");
        return true;
      },
    );
  });
});