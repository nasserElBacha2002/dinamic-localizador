import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  contractRevisionConfirmationDigest,
  contractRevisionFormChanged,
  defaultCommercialBenefitFormFromTerms,
  defaultContractRevisionForm,
  defaultContractRevisionFormFromTerm,
  defaultNegotiatedAgreementForm,
  describeContractRevisionChanges,
  validateCommercialBenefitForm,
  validateContractRevisionForm,
  validateNegotiatedAgreementForm,
} from "./company-commercial-form";
import type { BillingSubscriptionTerm } from "../../../types/billing-company-commercial";

describe("company commercial form validation", () => {
  it("requires plan on negotiated agreement", () => {
    const errors = validateNegotiatedAgreementForm(defaultNegotiatedAgreementForm());
    assert.ok(errors.billingPlanId);
  });

  it("requires explicit confirmation on contractual revision", () => {
    const form = defaultContractRevisionForm({
      agreedAmount: "100.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      seatMin: 1,
      seatMax: 10,
    });
    const errors = validateContractRevisionForm(form, null);
    assert.ok(errors.confirmChanges);
  });

  it("describes contractual changes for review", () => {
    const lines = describeContractRevisionChanges(
      {
        agreedAmount: "100.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: 1,
        seatMax: 10,
      },
      {
        ...defaultContractRevisionForm({
          agreedAmount: "100.000000",
          currency: "USD",
          billingPeriod: "MONTHLY",
          priceKind: "REGULAR",
          seatMin: 1,
          seatMax: 10,
        }),
        agreedAmount: "120.000000",
        confirmChanges: true,
      },
    );
    assert.ok(lines.some((line) => line.includes("120.000000")));
  });

  it("invalidates contractual confirmation when payload changes", () => {
    const base = defaultContractRevisionForm({
      agreedAmount: "100.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      seatMin: 1,
      seatMax: 10,
    });
  const digest = contractRevisionConfirmationDigest({ ...base, confirmChanges: true });
    const edited = { ...base, agreedAmount: "120.000000", confirmChanges: true };
    assert.equal(contractRevisionFormChanged(base, edited), true);
    assert.notEqual(contractRevisionConfirmationDigest(edited), digest);
  });

  it("seeds benefit form from current contractual terms", () => {
    const term: BillingSubscriptionTerm = {
      id: "t1",
      billingSubscriptionId: "s1",
      agreedAmount: "250.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      seatMin: 5,
      seatMax: 25,
      billingPlanId: null,
      billingPlanTierId: null,
      billingPlanPriceId: null,
      effectiveFrom: "2027-01-01T00:00:00.000Z",
      effectiveTo: null,
      cancelledAt: null,
      commercialReference: null,
      commercialBenefitKind: null,
      commercialBenefitBaseAmount: null,
      commercialBenefitDiscountPercent: null,
      commercialBenefitDiscountAmount: null,
      commercialBenefitReason: null,
      createdByUserId: null,
      adminRequestKey: null,
      adminRequestIdempotencyDigest: null,
      createdAt: "2027-01-01T00:00:00.000Z",
    };
    const form = defaultCommercialBenefitFormFromTerms(term);
    assert.equal(form.currency, "USD");
    assert.equal(form.seatMin, "5");
    assert.equal(form.baseAmount, "250.000000");
  });

  it("defaults contractual revision start to now instead of historical term", () => {
    const term: BillingSubscriptionTerm = {
      id: "t1",
      billingSubscriptionId: "s1",
      agreedAmount: "100.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      seatMin: 1,
      seatMax: 10,
      billingPlanId: null,
      billingPlanTierId: null,
      billingPlanPriceId: null,
      effectiveFrom: "2020-01-01T00:00:00.000Z",
      effectiveTo: null,
      cancelledAt: null,
      commercialReference: null,
      commercialBenefitKind: null,
      commercialBenefitBaseAmount: null,
      commercialBenefitDiscountPercent: null,
      commercialBenefitDiscountAmount: null,
      commercialBenefitReason: null,
      createdByUserId: null,
      adminRequestKey: null,
      adminRequestIdempotencyDigest: null,
      createdAt: "2020-01-01T00:00:00.000Z",
    };
    const form = defaultContractRevisionFormFromTerm(term);
    assert.notEqual(form.effectiveFromLocal, "");
  });

  it("requires matching digest when confirmation is checked", () => {
    const form = {
      ...defaultContractRevisionForm({
        agreedAmount: "100.000000",
        currency: "USD",
        billingPeriod: "MONTHLY",
        priceKind: "REGULAR",
        seatMin: 1,
        seatMax: 10,
      }),
      confirmChanges: true,
    };
    const errors = validateContractRevisionForm(form, null);
    assert.ok(errors.confirmChanges);
  });

  it("rejects benefit percent above 100", () => {
    const errors = validateCommercialBenefitForm({
      benefitKind: "PERCENT_DISCOUNT",
      baseAmount: "300.000000",
      discountPercent: "150",
      discountAmount: "",
      finalAgreedAmount: "90.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      seatMin: "1",
      seatMax: "",
      effectiveFromLocal: defaultNegotiatedAgreementForm().effectiveFromLocal,
      effectiveToLocal: "",
      reason: "Promo",
    });
    assert.ok(errors.discountPercent);
  });

  it("requires benefit kind", () => {
    const errors = validateCommercialBenefitForm({
      benefitKind: "",
      baseAmount: "",
      discountPercent: "",
      discountAmount: "",
      finalAgreedAmount: "90.000000",
      currency: "USD",
      billingPeriod: "MONTHLY",
      seatMin: "1",
      seatMax: "",
      effectiveFromLocal: defaultNegotiatedAgreementForm().effectiveFromLocal,
      effectiveToLocal: "",
      reason: "Promo",
    });
    assert.ok(errors.benefitKind);
  });
});