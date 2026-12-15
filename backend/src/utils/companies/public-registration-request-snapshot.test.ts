import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeDigestCandidatesFromStoredRegistrationRequest,
  readInitialObligationDueAtFromRequest,
} from "./public-registration-request-snapshot";
import type { CompanyRegistrationRequest } from "../../types/company-registration-request";
import { computePublicRegistrationDigestFromConfirmedReview } from "./public-registration-idempotency";

const baseRow = (): CompanyRegistrationRequest => ({
  id: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
  status: "ACTIVATED",
  registrationFlow: "CHECKOUT_BANK_TRANSFER",
  companyName: "Empresa Demo",
  defaultTimezone: "America/Argentina/Buenos_Aires",
  ownerName: "Dueño",
  ownerEmailNormalized: "owner@demo.test",
  billingPlanId: "11111111-1111-1111-1111-111111111111",
  billingPlanTierId: "22222222-2222-2222-2222-222222222222",
  billingPlanPriceId: "33333333-3333-3333-3333-333333333333",
  agreedAmount: "300.000000",
  currency: "USD",
  billingPeriod: "MONTHLY",
  priceKind: "REGULAR",
  seatMin: 1,
  seatMax: 50,
  commercialSnapshot: JSON.stringify({
    confirmed: {
      billingPlanId: "11111111-1111-1111-1111-111111111111",
      billingPlanTierId: "22222222-2222-2222-2222-222222222222",
      billingPlanPriceId: "33333333-3333-3333-3333-333333333333",
      amount: "300.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      seatMin: 1,
      seatMax: 50,
      validatedAt: "2026-06-01T12:00:00.000Z",
    },
    submitted: {
      companyName: "Empresa Demo",
      defaultTimezone: "America/Argentina/Buenos_Aires",
      ownerName: "Dueño",
      ownerEmail: "owner@demo.test",
      checkoutChannel: "BANK_TRANSFER",
      simulationOutcome: null,
      registrationTermsFingerprint: "f".repeat(64),
    },
    acceptedContract: {
      registrationTermsText: "Términos",
      registrationTermsFingerprint: "f".repeat(64),
      initialObligationDueCalendarDays: 7,
      initialObligationDueAt: "2030-01-08T12:00:00.000Z",
    },
  }),
  idempotencyKey: "idem-key",
  requestDigest: "",
  simulationOutcome: null,
  companyId: "b1b2c3d4-e5f6-4789-a012-3456789abcde",
  billingSubscriptionId: null,
  taxIdNormalized: null,
  emailVerifiedAt: null,
  trialProvisionedAt: null,
  offerValidatedAt: "2026-06-01T12:00:00.000Z",
  createdAt: "2026-06-01T12:00:00.000Z",
  updatedAt: "2026-06-01T12:00:00.000Z",
});

describe("public-registration-request-snapshot", () => {
  it("reads initial obligation due at from accepted contract snapshot", () => {
    const due = readInitialObligationDueAtFromRequest(baseRow());
    assert.equal(due, "2030-01-08T12:00:00.000Z");
  });

  it("recomputes digest candidates from stored registration request", () => {
    const row = baseRow();
    const digest = computePublicRegistrationDigestFromConfirmedReview({
      companyName: "Empresa Demo",
      defaultTimezone: "America/Argentina/Buenos_Aires",
      ownerName: "Dueño",
      ownerEmail: "owner@demo.test",
      confirmedCommercialReview: JSON.parse(row.commercialSnapshot).confirmed,
      checkoutChannel: "BANK_TRANSFER",
      simulationOutcome: null,
      registrationTermsFingerprint: "f".repeat(64),
    });
    row.requestDigest = digest;
    const candidates = computeDigestCandidatesFromStoredRegistrationRequest(row);
    assert.ok(candidates.includes(digest));
  });
});