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

  it("calculates PERCENT_REMAINING with DECIMAL(18,6) precision", () => {
    const snapshotBase = {
      ...conditions.snapshot,
      referenceMonthlyAmount: "3.600000",
      cancellationPolicy: { kind: "PERCENT_REMAINING", percent: "50" },
    };
    const half = assessCancellationPenalty({
      phase: "PAID_COMMITMENT",
      policy: { kind: "PERCENT_REMAINING", percent: "50" },
      conditions: {
        ...snapshotBase,
        calendar: {
          ...conditions.snapshot.calendar,
          stages: conditions.snapshot.calendar.stages.map((stage) =>
            stage.stageKind === "PAID_COMMITMENT"
              ? { ...stage, periodCount: 1, startsOn: "2027-04-01", endsOn: "2028-04-01" }
              : stage,
          ),
        },
      },
      calendarDate: "2027-04-15",
    });
    assert.equal(decimal18_6Equal(half.totalPenaltyAmount ?? "", "1.800000"), true);

    const snapshot25 = {
      ...conditions.snapshot,
      referenceMonthlyAmount: "1.200000",
    };
    const quarter = assessCancellationPenalty({
      phase: "PAID_COMMITMENT",
      policy: { kind: "PERCENT_REMAINING", percent: "25" },
      conditions: {
        ...snapshot25,
        calendar: {
          ...conditions.snapshot.calendar,
          stages: conditions.snapshot.calendar.stages.map((stage) =>
            stage.stageKind === "PAID_COMMITMENT"
              ? { ...stage, periodCount: 1, startsOn: "2027-04-01", endsOn: "2028-04-01" }
              : stage,
          ),
        },
      },
      calendarDate: "2027-04-15",
    });
    assert.equal(decimal18_6Equal(quarter.totalPenaltyAmount ?? "", "0.300000"), true);
  });

  it("includes typed cancellation policy from snapshot", () => {
    const built = buildAdhesionConditions({
      ...{
        promotionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        promotionCode: ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode,
        termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
        billingPlanId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        billingPlanCode: ARGENTINA_LAUNCH_2027_FIXTURE.billingPlanCode,
        referenceCurrency: ARGENTINA_LAUNCH_2027_FIXTURE.referenceCurrency,
        referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
        stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
        effectiveStartOn: "2027-02-01",
      },
      cancellationPolicy: { kind: "NONE" },
    });
    assert.equal(resolveCancellationPolicyFromSnapshot(built.snapshot).kind, "NONE");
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