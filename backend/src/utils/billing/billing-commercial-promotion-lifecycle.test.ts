import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAdhesionConditions } from "./billing-commercial-promotion-policy";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../../services/billing/billing-commercial-promotion-argentina-2027.fixture";
import {
  acceptanceRequiredBeforeCommercialStatus,
  classifyCancellationPhase,
  countPaidMonthsInCalendar,
  planAdhesionLifecycleReconciliation,
  resolveEffectiveCommitmentStartedOn,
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
  it("requires acceptance before bonified commitment for Argentina fixture", () => {
    assert.equal(acceptanceRequiredBeforeCommercialStatus(conditions.calendar.stages, "TRIAL"), false);
    assert.equal(acceptanceRequiredBeforeCommercialStatus(conditions.calendar.stages, "BONIFIED"), true);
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

  it("blocks entering bonified month without acceptance", () => {
    const plan = planAdhesionLifecycleReconciliation({
      currentStatus: "TRIAL",
      acceptanceResumeStatus: null,
      stages: conditions.calendar.stages,
      calendar: conditions.calendar,
      calendarDate: "2027-03-15",
      acceptance: null,
      adhesionTermsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      adhesionConditionsDigest: conditions.digest,
    });
    assert.equal(plan.transitions[0]?.to, "AWAITING_ACCEPTANCE");
    assert.equal(plan.transitions[0]?.acceptanceResumeStatus, "TRIAL");
  });

  it("resumes from awaiting acceptance to first commercial stage when suspended from pending", () => {
    const plan = planAdhesionLifecycleReconciliation({
      currentStatus: "AWAITING_ACCEPTANCE",
      acceptanceResumeStatus: "PENDING",
      stages: conditions.calendar.stages,
      calendar: conditions.calendar,
      calendarDate: "2027-03-15",
      acceptance: {
        termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
        conditionsDigest: conditions.digest,
      },
      adhesionTermsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      adhesionConditionsDigest: conditions.digest,
    });
    assert.equal(plan.transitions[0]?.from, "AWAITING_ACCEPTANCE");
    assert.equal(plan.transitions[0]?.to, "TRIAL");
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

  it("counts paid periods by contractual month boundaries", () => {
    assert.deepEqual(
      countPaidMonthsInCalendar({
        conditions: conditions.snapshot,
        calendarDate: "2027-04-15",
        commitmentStartedOn: "2027-03-01",
      }),
      { completedPaidMonths: 0, remainingPaidMonths: 12, consumedBonifiedMonths: 1 },
    );
    assert.deepEqual(
      countPaidMonthsInCalendar({
        conditions: conditions.snapshot,
        calendarDate: "2027-05-15",
        commitmentStartedOn: "2027-03-01",
      }),
      { completedPaidMonths: 0, remainingPaidMonths: 12, consumedBonifiedMonths: 2 },
    );
    assert.deepEqual(
      countPaidMonthsInCalendar({
        conditions: conditions.snapshot,
        calendarDate: "2027-06-01",
        commitmentStartedOn: "2027-03-01",
      }),
      { completedPaidMonths: 1, remainingPaidMonths: 11, consumedBonifiedMonths: 2 },
    );
  });

  it("covers temporal commitment boundaries for acceptance timing", () => {
    const tz = conditions.calendar.timeZone;
    const planned = "2027-03-01";
    assert.equal(
      resolveEffectiveCommitmentStartedOn({
        plannedCommitmentStartOn: planned,
        acceptedAt: new Date("2027-02-28T12:00:00.000Z"),
        timeZone: tz,
      }),
      planned,
    );
    assert.equal(
      resolveEffectiveCommitmentStartedOn({
        plannedCommitmentStartOn: planned,
        acceptedAt: new Date("2027-03-01T08:00:00.000Z"),
        timeZone: tz,
      }),
      planned,
    );
    assert.equal(
      resolveEffectiveCommitmentStartedOn({
        plannedCommitmentStartOn: planned,
        acceptedAt: new Date("2027-04-15T12:00:00.000Z"),
        timeZone: tz,
      }),
      "2027-04-15",
    );
  });

  it("never backdates effective commitment before acceptance day", () => {
    assert.equal(
      resolveEffectiveCommitmentStartedOn({
        plannedCommitmentStartOn: "2027-03-01",
        acceptedAt: new Date("2027-04-15T12:00:00.000Z"),
        timeZone: conditions.calendar.timeZone,
      }),
      "2027-04-15",
    );
    assert.equal(
      resolveEffectiveCommitmentStartedOn({
        plannedCommitmentStartOn: "2027-03-01",
        acceptedAt: new Date("2027-02-28T12:00:00.000Z"),
        timeZone: conditions.calendar.timeZone,
      }),
      "2027-03-01",
    );
  });

  it("classifies stale TRIAL status using calendar when bonified period started", () => {
    const phase = classifyCancellationPhase({
      status: "TRIAL",
      calendarDate: "2027-03-15",
      calendar: conditions.calendar,
      acceptance: null,
      adhesionTermsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      adhesionConditionsDigest: conditions.digest,
      commitmentStartedOn: null,
    });
    assert.equal(phase, "TRIAL_NO_COMMITMENT");
  });
});