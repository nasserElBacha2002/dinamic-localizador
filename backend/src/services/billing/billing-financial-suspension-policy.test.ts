import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyFinancialSuspensionPolicyOverlay } from "./billing-financial-suspension-policy";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";

const basePolicy = (): CompanyBillingPolicy => ({
  companyId: "22222222-2222-2222-2222-222222222222",
  isExempt: false,
  exemptionReason: null,
  requiresPayment: true,
  enforceSeatLimit: true,
  allowCommercialSuspension: false,
  commercialModality: "STANDARD",
  operationalRestriction: "NONE",
  trialEndsAt: null,
  trialStartedAt: null,
  financialSuspensionActive: false,
  financialSuspensionStartedAt: null,
});

describe("billing financial suspension policy overlay", () => {
  it("hides suspension flags and restriction when enforcement is off", () => {
    const original = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
    process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = "false";
    const policy = applyFinancialSuspensionPolicyOverlay(basePolicy(), {
      id: "11111111-1111-1111-1111-111111111111",
      companyId: basePolicy().companyId,
      suspensionCause: "AUTOMATIC_DELINQUENCY",
      origin: "AUTOMATIC_SYSTEM",
      startedAt: "2030-02-01T00:00:00.000Z",
      resolvedAt: null,
      resolutionCause: null,
      adminActorUserId: null,
      createdAt: "2030-02-01T00:00:00.000Z",
      updatedAt: "2030-02-01T00:00:00.000Z",
    });
    assert.equal(policy.financialSuspensionActive, false);
    assert.equal(policy.operationalRestriction, "NONE");
    process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = original;
  });

  it("does not apply operational restriction when company is exempt despite open episode", () => {
    const original = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
    process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = "true";
    const policy = applyFinancialSuspensionPolicyOverlay(
      { ...basePolicy(), isExempt: true, requiresPayment: false },
      {
        id: "11111111-1111-1111-1111-111111111111",
        companyId: basePolicy().companyId,
        suspensionCause: "AUTOMATIC_DELINQUENCY",
        origin: "AUTOMATIC_SYSTEM",
        startedAt: "2030-02-01T00:00:00.000Z",
        resolvedAt: null,
        resolutionCause: null,
        adminActorUserId: null,
        createdAt: "2030-02-01T00:00:00.000Z",
        updatedAt: "2030-02-01T00:00:00.000Z",
      },
    );
    assert.equal(policy.operationalRestriction, "NONE");
    assert.equal(policy.financialSuspensionActive, false);
    process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = original;
  });

  it("applies FINANCIAL_PAYMENT_SUSPENDED when enforcement is enabled", () => {
    const original = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
    process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = "true";
    const policy = applyFinancialSuspensionPolicyOverlay(basePolicy(), {
      id: "11111111-1111-1111-1111-111111111111",
      companyId: basePolicy().companyId,
      suspensionCause: "AUTOMATIC_DELINQUENCY",
      origin: "AUTOMATIC_SYSTEM",
      startedAt: "2030-02-01T00:00:00.000Z",
      resolvedAt: null,
      resolutionCause: null,
      adminActorUserId: null,
      createdAt: "2030-02-01T00:00:00.000Z",
      updatedAt: "2030-02-01T00:00:00.000Z",
    });
    assert.equal(policy.operationalRestriction, "FINANCIAL_PAYMENT_SUSPENDED");
    process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED = original;
  });
});