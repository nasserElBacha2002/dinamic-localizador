import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAdhesionConditions } from "./billing-commercial-promotion-policy";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../../services/billing/billing-commercial-promotion-argentina-2027.fixture";
import {
  assessCancellationPenalty,
  resolveCancellationPolicyFromSnapshot,
} from "./billing-commercial-promotion-cancellation-penalty";
import { decimal18_6Equal } from "./commercial-benefit-decimal";

const conditions = buildAdhesionConditions({
  promotionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
  termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
  billingPlanId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  billingPlanCode: ARGENTINA_LAUNCH_2027_FIXTURE.billingPlanCode,
  referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
  referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
  stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
  effectiveStartOn: "2027-02-01",
});

describe("billing-commercial-promotion-cancellation-penalty", () => {
  it("returns undefined policy when snapshot has no policy", () => {
    const policy = resolveCancellationPolicyFromSnapshot(conditions.snapshot);
    assert.equal(policy.kind, "UNDEFINED");
    const assessment = assessCancellationPenalty({
      phase: "PAID_COMMITMENT",
      policy,
      conditions: conditions.snapshot,
      calendarDate: "2027-06-01",
    });
    assert.equal(assessment.requiresAdministrativeResolution, true);
    assert.equal(assessment.totalPenaltyAmount, null);
  });

  it("calculates fixed months penalty", () => {
    const snapshot = {
      ...conditions.snapshot,
      cancellationPolicy: { kind: "FIXED_MONTHS", months: 2 },
    };
    const assessment = assessCancellationPenalty({
      phase: "PAID_COMMITMENT",
      policy: { kind: "FIXED_MONTHS", months: 2 },
      conditions: snapshot,
      calendarDate: "2027-06-01",
    });
    assert.equal(decimal18_6Equal(assessment.totalPenaltyAmount ?? "", "600.000000"), true);
  });

  it("returns zero penalty in trial", () => {
    const assessment = assessCancellationPenalty({
      phase: "TRIAL_NO_COMMITMENT",
      policy: { kind: "UNDEFINED" },
      conditions: conditions.snapshot,
      calendarDate: "2027-02-15",
    });
    assert.equal(assessment.requiresAdministrativeResolution, false);
    assert.equal(decimal18_6Equal(assessment.totalPenaltyAmount ?? "", "0.000000"), true);
  });
});