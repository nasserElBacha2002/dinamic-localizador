import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { AppError } from "../../errors/app-error";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";
import { buildAdhesionConditions } from "../../utils/billing/billing-commercial-promotion-policy";
import { billingCommercialPromotionFinancialService } from "./billing-commercial-promotion-financial.service";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";
import { decimal18_6Equal } from "../../utils/billing/commercial-benefit-decimal";

setupUnitTestEnv();

const COMPANY_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADHESION_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROMOTION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const conditions = buildAdhesionConditions({
  promotionId: PROMOTION_ID,
  promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
  termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
  billingPlanId: PROMOTION_ID,
  billingPlanCode: ARGENTINA_LAUNCH_2027_FIXTURE.billingPlanCode,
  referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
  referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
  stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
  effectiveStartOn: "2027-02-01",
});

const baseAdhesion = {
  id: ADHESION_ID,
  companyId: COMPANY_ID,
  promotionId: PROMOTION_ID,
  termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
  conditionsSnapshot: conditions.json,
  conditionsDigest: conditions.digest,
  acceptanceResumeStatus: null,
  effectiveStartOn: "2027-02-01",
  registeredAt: "2027-01-01T00:00:00.000Z",
  commitmentEndsOn: "2028-05-01",
  paidPeriodStartsOn: "2027-05-01",
  calendarEndsOn: "2028-05-01",
  idempotencyKey: "key-1",
  createdByUserId: "00000000-0000-0000-0000-000000000099",
  cancelledAt: null,
  cancelledByUserId: null,
  cancellationReason: null,
  cancellationIdempotencyKey: null,
  commitmentStartedOn: "2027-03-01",
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
};

describe("billingCommercialPromotionFinancialService", () => {
  it("returns non-billable for trial month", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      ...baseAdhesion,
      status: "TRIAL",
    }));

    const result = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      contractPeriodStartOn: "2027-02-15",
    });
    assert.equal(result.billable, false);
    if (!result.billable) {
      assert.equal(result.reasonCode, "TRIAL_PERIOD");
    }
    assert.equal(result.debtAuthorization.debtAuthorized, false);
    mock.restoreAll();
  });

  it("returns economics with debt authorization in paid stage", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      ...baseAdhesion,
      status: "PAID_COMMITMENT",
    }));
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => ({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      acceptedByUserId: "00000000-0000-0000-0000-000000000099",
      acceptedAt: "2027-04-01T00:00:00.000Z",
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsSnapshot: conditions.json,
      conditionsDigest: conditions.digest,
      idempotencyKey: "accept-1",
      createdAt: "2027-04-01T00:00:00.000Z",
    }));

    const result = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      contractPeriodStartOn: "2027-06-01",
    });
    assert.equal(result.billable, true);
    if (result.billable) {
      assert.equal(result.contractCurrency, "USD");
      assert.equal(decimal18_6Equal(result.contractAmount, "300.000000"), true);
      assert.equal(result.debtAuthorization.debtAuthorized, true);
    }
    mock.restoreAll();
  });

  it("blocks debt when commercial status is pending in paid calendar month", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      ...baseAdhesion,
      status: "PENDING",
    }));

    const result = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      contractPeriodStartOn: "2027-06-01",
    });
    assert.equal(result.billable, true);
    if (result.billable) {
      assert.equal(result.debtAuthorization.debtAuthorized, false);
      assert.equal(result.debtAuthorization.debtAuthorizationReasonCode, "ADHESION_PENDING");
    }
    mock.restoreAll();
  });

  it("rejects cancelled adhesion without billable path", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      ...baseAdhesion,
      status: "CANCELLED",
      cancelledAt: "2027-03-01T00:00:00.000Z",
      cancelledByUserId: "00000000-0000-0000-0000-000000000099",
      cancellationReason: "test",
      cancellationIdempotencyKey: "cancel-1",
    }));

    const result = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      contractPeriodStartOn: "2027-06-01",
    });
    assert.equal(result.billable, false);
    mock.restoreAll();
  });

  it("authorizes debt when acceptance precedes the billing period start", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      ...baseAdhesion,
      status: "PAID_COMMITMENT",
      commitmentStartedOn: "2027-03-01",
    }));
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => ({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      acceptedByUserId: "00000000-0000-0000-0000-000000000099",
      acceptedAt: "2027-03-01T08:00:00.000Z",
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsSnapshot: conditions.json,
      conditionsDigest: conditions.digest,
      idempotencyKey: "accept-1",
      createdAt: "2027-03-01T08:00:00.000Z",
    }));
    const result = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      contractPeriodStartOn: "2027-05-01",
    });
    assert.equal(result.billable, true);
    if (result.billable) {
      assert.equal(result.debtAuthorization.debtAuthorized, true);
    }
    mock.restoreAll();
  });

  it("blocks retroactive debt when acceptance is after the billing period start", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      ...baseAdhesion,
      status: "PAID_COMMITMENT",
      commitmentStartedOn: "2027-05-10",
    }));
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => ({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      acceptedByUserId: "00000000-0000-0000-0000-000000000099",
      acceptedAt: "2027-05-10T12:00:00.000Z",
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsSnapshot: conditions.json,
      conditionsDigest: conditions.digest,
      idempotencyKey: "accept-1",
      createdAt: "2027-05-10T12:00:00.000Z",
    }));

    const result = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      contractPeriodStartOn: "2027-05-01",
    });
    assert.equal(result.billable, true);
    if (result.billable) {
      assert.equal(result.debtAuthorization.debtAuthorized, false);
      assert.equal(
        result.debtAuthorization.debtAuthorizationReasonCode,
        "LATE_ACCEPTANCE_ADMINISTRATIVE_RESOLUTION",
      );
    }
    mock.restoreAll();
  });

  it("rejects acceptance when digest matches but terms version differs", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      ...baseAdhesion,
      status: "PAID_COMMITMENT",
    }));
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => ({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      companyId: COMPANY_ID,
      adhesionId: ADHESION_ID,
      acceptedByUserId: "00000000-0000-0000-0000-000000000099",
      acceptedAt: "2027-04-01T00:00:00.000Z",
      termsVersion: "wrong-version",
      conditionsSnapshot: conditions.json,
      conditionsDigest: conditions.digest,
      idempotencyKey: "accept-1",
      createdAt: "2027-04-01T00:00:00.000Z",
    }));

    await assert.rejects(
      () =>
        billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
          companyId: COMPANY_ID,
          adhesionId: ADHESION_ID,
          contractPeriodStartOn: "2027-06-01",
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
    );
    mock.restoreAll();
  });

  it("isolates companies", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => null);
    await assert.rejects(
      () =>
        billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
          companyId: COMPANY_ID,
          adhesionId: ADHESION_ID,
          contractPeriodStartOn: "2027-06-01",
        }),
      (error: unknown) => error instanceof AppError && error.code === "BILLING_PROMOTION_ADHESION_NOT_FOUND",
    );
    mock.restoreAll();
  });
});