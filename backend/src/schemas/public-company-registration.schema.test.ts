import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { submitPublicCompanyRegistrationCheckoutSchema } from "./public-company-registration.schema";
import { submitPublicPromotionRegistrationSchema } from "./public-company-registration-promotion.schema";

describe("public-company-registration.schema", () => {
  it("requires matching owner passwords", () => {
    const parsed = submitPublicCompanyRegistrationCheckoutSchema.safeParse({
      registrationRequestKey: "idem-key-12345678",
      company: { name: "Acme", defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: {
        name: "Owner",
        email: "owner@example.com",
        password: "secure-password",
        passwordConfirmation: "other-password",
      },
      commercialSelection: {
        billingPlanId: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
        billingPlanTierId: "b1b2c3d4-e5f6-4789-a012-3456789abcde",
        billingPlanPriceId: "c1b2c3d4-e5f6-4789-a012-3456789abcde",
      },
      confirmedCommercialReview: {
        billingPlanId: "a1b2c3d4-e5f6-4789-a012-3456789abcde",
        billingPlanTierId: "b1b2c3d4-e5f6-4789-a012-3456789abcde",
        billingPlanPriceId: "c1b2c3d4-e5f6-4789-a012-3456789abcde",
        amount: "100.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: 1,
        seatMax: 10,
        validatedAt: "2026-06-01T00:00:00.000Z",
      },
      simulationOutcome: "APPROVED",
      companyWebsite: "",
    });
    assert.equal(parsed.success, false);
  });

  it("acepta attribution opcional en registro promocional sin endurecer el trial", () => {
    const parsed = submitPublicPromotionRegistrationSchema.safeParse({
      registrationRequestKey: "idem-key-12345678",
      promotionCode: "ARGENTINA_LAUNCH_2027",
      company: { name: "Acme", defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email: "owner@example.com" },
      companyWebsite: "",
      attribution: { utm_source: "google", extra: "ignored-by-service" },
    });
    assert.equal(parsed.success, true);
  });

  it("acepta attribution no objeto sin rechazar el POST (saneamiento en servicio)", () => {
    const parsed = submitPublicPromotionRegistrationSchema.safeParse({
      registrationRequestKey: "idem-key-12345678",
      promotionCode: "ARGENTINA_LAUNCH_2027",
      company: { name: "Acme", defaultTimezone: "America/Argentina/Buenos_Aires" },
      owner: { name: "Owner", email: "owner@example.com" },
      companyWebsite: "",
      attribution: "not-an-object",
    });
    assert.equal(parsed.success, true);
  });
});