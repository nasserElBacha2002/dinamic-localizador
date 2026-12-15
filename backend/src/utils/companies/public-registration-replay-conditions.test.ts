import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import { computePublicRegistrationDigestFromConfirmedReview } from "./public-registration-idempotency";
import { assertIncomingRegistrationMatchesStoredConditions } from "./public-registration-replay-conditions";
import type { CompanyRegistrationRequest } from "../../types/company-registration-request";
import type { PublicCompanyRegistrationCheckoutInput } from "../../schemas/public-company-registration.schema";

const confirmedReview = {
  billingPlanId: "11111111-1111-1111-1111-111111111111",
  billingPlanTierId: "22222222-2222-2222-2222-222222222222",
  billingPlanPriceId: "33333333-3333-3333-3333-333333333333",
  amount: "300.000000",
  currency: "USD",
  billingPeriod: "MONTHLY" as const,
  priceKind: "REGULAR" as const,
  seatMin: 1,
  seatMax: 50,
  validatedAt: "2026-06-01T12:00:00.000Z",
};

const buildStored = (overrides?: Partial<CompanyRegistrationRequest>): CompanyRegistrationRequest => {
  const fingerprint = "f".repeat(64);
  const digest = computePublicRegistrationDigestFromConfirmedReview({
    companyName: "Empresa Demo",
    defaultTimezone: "America/Argentina/Buenos_Aires",
    ownerName: "Dueño",
    ownerEmail: "owner@demo.test",
    confirmedCommercialReview: confirmedReview,
    checkoutChannel: "BANK_TRANSFER",
    simulationOutcome: null,
    registrationTermsFingerprint: fingerprint,
  });
  return {
    id: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
    status: "ACTIVATED",
    registrationFlow: "CHECKOUT_BANK_TRANSFER",
    companyName: "Empresa Demo",
    defaultTimezone: "America/Argentina/Buenos_Aires",
    ownerName: "Dueño",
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
        companyName: "Empresa Demo",
        defaultTimezone: "America/Argentina/Buenos_Aires",
        ownerName: "Dueño",
        ownerEmail: "owner@demo.test",
        checkoutChannel: "BANK_TRANSFER",
        simulationOutcome: null,
        registrationTermsFingerprint: fingerprint,
      },
      acceptedContract: {
        registrationTermsFingerprint: fingerprint,
      },
    }),
    idempotencyKey: "idem-key",
    requestDigest: digest,
    simulationOutcome: null,
    companyId: "b1b2c3d4-e5f6-4789-a012-3456789abcde",
    billingSubscriptionId: null,
    taxIdNormalized: null,
    emailVerifiedAt: null,
    trialProvisionedAt: null,
    offerValidatedAt: confirmedReview.validatedAt,
    createdAt: confirmedReview.validatedAt,
    updatedAt: confirmedReview.validatedAt,
    ...overrides,
  };
};

const baseInput = (): PublicCompanyRegistrationCheckoutInput => ({
  registrationRequestKey: "idem-key",
  company: {
    name: "Empresa Demo",
    defaultTimezone: "America/Argentina/Buenos_Aires",
  },
  owner: {
    name: "Dueño",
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
  checkoutChannel: "BANK_TRANSFER",
  acceptedRegistrationTerms: true,
  acceptedRegistrationTermsVersion: "f".repeat(64),
  companyWebsite: "",
});

const expectConflict = (input: PublicCompanyRegistrationCheckoutInput, stored: CompanyRegistrationRequest) => {
  assert.throws(
    () => assertIncomingRegistrationMatchesStoredConditions(stored, input),
    (error: unknown) => error instanceof AppError && error.code === "PUBLIC_REGISTRATION_IDEMPOTENCY_CONFLICT",
  );
};

describe("public-registration replay conditions", () => {
  it("accepts a matching replay payload", () => {
    const stored = buildStored();
    assertIncomingRegistrationMatchesStoredConditions(stored, baseInput());
  });

  it("rejects modified amount", () => {
    const stored = buildStored();
    expectConflict(
      {
        ...baseInput(),
        confirmedCommercialReview: { ...confirmedReview, amount: "301.000000" },
      },
      stored,
    );
  });

  it("rejects modified currency", () => {
    expectConflict(
      {
        ...baseInput(),
        confirmedCommercialReview: { ...confirmedReview, currency: "EUR" },
      },
      buildStored(),
    );
  });

  it("rejects modified billing period", () => {
    expectConflict(
      {
        ...baseInput(),
        confirmedCommercialReview: { ...confirmedReview, billingPeriod: "ANNUAL" },
      },
      buildStored(),
    );
  });

  it("rejects modified checkout channel", () => {
    expectConflict(
      {
        ...baseInput(),
        checkoutChannel: "CHECKOUT_SIMULATION",
        simulationOutcome: "REJECTED",
        acceptedRegistrationTerms: undefined,
        acceptedRegistrationTermsVersion: undefined,
      },
      buildStored(),
    );
  });

  it("allows replay when legacy payloads omit checkoutChannel", () => {
    const fingerprint = "f".repeat(64);
    const digest = computePublicRegistrationDigestFromConfirmedReview({
      companyName: "Empresa Demo",
      defaultTimezone: "America/Argentina/Buenos_Aires",
      ownerName: "Dueño",
      ownerEmail: "owner@demo.test",
      confirmedCommercialReview: confirmedReview,
      checkoutChannel: "BANK_TRANSFER",
      simulationOutcome: null,
      registrationTermsFingerprint: fingerprint,
    });
    const stored = buildStored({
      requestDigest: digest,
      commercialSnapshot: JSON.stringify({
        confirmed: confirmedReview,
        submitted: {
          companyName: "Empresa Demo",
          defaultTimezone: "America/Argentina/Buenos_Aires",
          ownerName: "Dueño",
          ownerEmail: "owner@demo.test",
          registrationTermsFingerprint: fingerprint,
        },
        acceptedContract: {
          registrationTermsFingerprint: fingerprint,
        },
      }),
    });
    const legacyInput = {
      ...baseInput(),
      checkoutChannel: undefined,
    };
    assertIncomingRegistrationMatchesStoredConditions(stored, legacyInput);
  });

  it("rejects modified commercial selection", () => {
    expectConflict(
      {
        ...baseInput(),
        commercialSelection: {
          billingPlanId: "99999999-9999-9999-9999-999999999999",
          billingPlanTierId: confirmedReview.billingPlanTierId,
          billingPlanPriceId: confirmedReview.billingPlanPriceId,
        },
      },
      buildStored(),
    );
  });

  it("rejects modified simulation outcome for stored simulation requests", () => {
    const digest = computePublicRegistrationDigestFromConfirmedReview({
      companyName: "Empresa Demo",
      defaultTimezone: "America/Argentina/Buenos_Aires",
      ownerName: "Dueño",
      ownerEmail: "owner@demo.test",
      confirmedCommercialReview: confirmedReview,
      checkoutChannel: "CHECKOUT_SIMULATION",
      simulationOutcome: "REJECTED",
    });
    const stored = buildStored({
      registrationFlow: "CHECKOUT_SIMULATION",
      simulationOutcome: "REJECTED",
      requestDigest: digest,
      commercialSnapshot: JSON.stringify({
        confirmed: confirmedReview,
        submitted: {
          checkoutChannel: "CHECKOUT_SIMULATION",
          simulationOutcome: "REJECTED",
        },
      }),
    });
    expectConflict(
      {
        ...baseInput(),
        checkoutChannel: "CHECKOUT_SIMULATION",
        simulationOutcome: "APPROVED",
        acceptedRegistrationTerms: undefined,
        acceptedRegistrationTermsVersion: undefined,
      },
      stored,
    );
  });

  it("rejects modified accepted terms fingerprint", () => {
    expectConflict(
      {
        ...baseInput(),
        acceptedRegistrationTermsVersion: "a".repeat(64),
      },
      buildStored(),
    );
  });
});