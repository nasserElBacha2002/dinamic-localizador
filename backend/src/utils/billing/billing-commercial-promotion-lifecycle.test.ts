import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAdhesionConditions } from "./billing-commercial-promotion-policy";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../../services/billing/billing-commercial-promotion-argentina-2027.fixture";
import {
  acceptanceRequiredBeforeCommercialStatus,
  planAdhesionLifecycleReconciliation,
  resolveIdealAdhesionStatus,
} from "./billing-commercial-promotion-lifecycle";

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

describe("billing-commercial-promotion-lifecycle", () => {
  it("requires acceptance only before paid commitment for Argentina fixture", () => {
    assert.equal(acceptanceRequiredBeforeCommercialStatus(conditions.calendar.stages, "TRIAL"), false);
    assert.equal(acceptanceRequiredBeforeCommercialStatus(conditions.calendar.stages, "BONIFIED"), false);
    assert.equal(acceptanceRequiredBeforeCommercialStatus(conditions.calendar.stages, "PAID_COMMITMENT"), true);
  });

  it("plans catch-up from PENDING to TRIAL in February 2027", () => {
    const plan = planAdhesionLifecycleReconciliation({
      currentStatus: "PENDING",
      acceptanceResumeStatus: null,
      stages: conditions.calendar.stages,
      calendar: conditions.calendar,
      calendarDate: "2027-02-15",
      acceptance: null,
      adhesionTermsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      adhesionConditionsDigest: conditions.digest,
    });
    assert.deepEqual(plan.transitions, [{ from: "PENDING", to: "TRIAL", acceptanceResumeStatus: null }]);
  });

  it("blocks paid stage without acceptance", () => {
    const plan = planAdhesionLifecycleReconciliation({
      currentStatus: "BONIFIED",
      acceptanceResumeStatus: null,
      stages: conditions.calendar.stages,
      calendar: conditions.calendar,
      calendarDate: "2027-05-15",
      acceptance: null,
      adhesionTermsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      adhesionConditionsDigest: conditions.digest,
    });
    assert.equal(plan.transitions[0]?.to, "AWAITING_ACCEPTANCE");
    assert.equal(plan.transitions[0]?.acceptanceResumeStatus, "PAID_COMMITMENT");
  });

  it("completes after calendar end when already in paid stage", () => {
    assert.equal(
      resolveIdealAdhesionStatus({ calendar: conditions.calendar, calendarDate: "2028-05-02" }),
      "COMPLETED",
    );
    const plan = planAdhesionLifecycleReconciliation({
      currentStatus: "PAID_COMMITMENT",
      acceptanceResumeStatus: null,
      stages: conditions.calendar.stages,
      calendar: conditions.calendar,
      calendarDate: "2028-05-02",
      acceptance: {
        termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
        conditionsDigest: conditions.digest,
      },
      adhesionTermsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      adhesionConditionsDigest: conditions.digest,
    });
    assert.deepEqual(plan.transitions, [
      { from: "PAID_COMMITMENT", to: "COMPLETED", acceptanceResumeStatus: null },
    ]);
  });
});