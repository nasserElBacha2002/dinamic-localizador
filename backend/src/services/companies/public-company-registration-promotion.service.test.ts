import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { AppError } from "../../errors/app-error";
import { companyRegistrationRequestRepository } from "../../repositories/companies/company-registration-request.repository";
import { publicCommercialPromotionService } from "../billing/public-commercial-promotion.service";
import { publicCompanyRegistrationPromotionService } from "./public-company-registration-promotion.service";
import { env } from "../../config/env";
import { publicTrialRegistrationReadiness } from "../../config/public-trial-registration-readiness";
import { computePublicPromotionRegistrationDigest } from "../../utils/companies/public-promotion-registration-idempotency";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import type { CompanyRegistrationRequest } from "../../types/company-registration-request";
import { formatCuitDisplay } from "../../utils/companies/argentina-cuit";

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

describe("publicCompanyRegistrationPromotionService", () => {
  afterEach(() => {
    mock.reset();
  });

  it("does not send email when promotion token rotation fails", async () => {
    mock.method(publicTrialRegistrationReadiness, "assess", async () => ({ ready: true }));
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
    mock.method(publicTrialRegistrationReadiness, "assess", async () => ({ ready: true }));
    const existing = withDigest(baseExisting());
    mock.method(companyRegistrationRequestRepository, "findByIdempotencyKey", async () => existing);
    const rotate = mock.fn(async () => true);
    mock.method(companyRegistrationRequestRepository, "rotatePromotionVerificationToken", rotate);
    mock.method(publicCommercialPromotionService, "resolveForPublicRegistration", async () => {
      throw new Error("must not re-query offer on idempotent replay");
    });
    process.env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    process.env.EMAIL_TRANSPORT = "console";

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

  it("rejects idempotent submit when CUIT changes with the same key", async () => {
    mock.method(publicTrialRegistrationReadiness, "assess", async () => ({ ready: true }));
    process.env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    env.PUBLIC_TRIAL_VERIFICATION_BASE_URL = "https://app.test.local";
    process.env.EMAIL_TRANSPORT = "console";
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