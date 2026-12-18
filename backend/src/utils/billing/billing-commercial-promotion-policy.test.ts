import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "../../services/billing/billing-commercial-promotion-argentina-2027.fixture";
import {
  assertAdhesionCancellation,
  assertAdhesionTransition,
  assertPersistedCalendarMatches,
  assertPromotionAdhesionEligible,
  assertPromotionMutableDraft,
  assertPromotionTransition,
  assertSameCompany,
  buildAdhesionConditions,
  normalizePromotionDraft,
  resolveAcceptance,
  resolveAdhesionCreate,
} from "./billing-commercial-promotion-policy";
import { parseStoredPromotionSnapshot } from "./billing-commercial-promotion-snapshot";

const COMPANY_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COMPANY_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PLAN_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PROMOTION_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const USER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER_USER = "ffffffff-ffff-4fff-8fff-ffffffffffff";

const codeOf = (error: unknown): string => (error as AppError).code;

const argentinaDraft = () =>
  normalizePromotionDraft({
    promotionCode: "argentina_launch_2027",
    displayName: ARGENTINA_LAUNCH_2027_FIXTURE.displayName,
    billingPlanId: PLAN_ID,
    referenceCurrency: "usd",
    referenceMonthlyAmount: ARGENTINA_LAUNCH_2027_FIXTURE.referenceMonthlyAmount,
    termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
    stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
  });

describe("commercial promotion policy", () => {
  it("normalizes a valid draft and rejects invalid definitions", () => {
    const draft = argentinaDraft();
    assert.equal(draft.promotionCode, "ARGENTINA_LAUNCH_2027");
    assert.equal(draft.referenceCurrency, "USD");
    assert.equal(draft.referenceMonthlyAmount, "300");
    assert.equal(draft.stages.length, 3);
    assert.throws(
      () => normalizePromotionDraft({ ...argentinaDraft(), promotionCode: "bad code", stages: draft.stages, billingPlanId: PLAN_ID, displayName: "Nombre", referenceCurrency: "USD", referenceMonthlyAmount: "300", termsVersion: "AR-2027-v1" }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_CODE",
    );
    assert.throws(
      () =>
        normalizePromotionDraft({
          promotionCode: "VALID_CODE",
          displayName: "Nombre",
          billingPlanId: PLAN_ID,
          referenceCurrency: "USD",
          referenceMonthlyAmount: "-1",
          termsVersion: "v1",
          stages: draft.stages,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_AMOUNT",
    );
    assert.throws(
      () =>
        normalizePromotionDraft({
          promotionCode: "VALID_CODE",
          displayName: "Nombre",
          billingPlanId: PLAN_ID,
          referenceCurrency: "USD",
          referenceMonthlyAmount: "10",
          termsVersion: "v1",
          stages: [],
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_STAGES",
    );
    assert.throws(
      () =>
        normalizePromotionDraft({
          promotionCode: "VALID_CODE",
          displayName: "Nombre",
          billingPlanId: PLAN_ID,
          referenceCurrency: "USD",
          referenceMonthlyAmount: "10",
          termsVersion: "v1",
          stages: [
            draft.stages[0],
            { ...draft.stages[2], stageOrder: 3 },
          ],
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_STAGES",
    );
    assert.throws(
      () =>
        normalizePromotionDraft({
          promotionCode: "VALID_CODE",
          displayName: "Nombre",
          billingPlanId: PLAN_ID,
          referenceCurrency: "USD",
          referenceMonthlyAmount: "10",
          termsVersion: "v1",
          stages: [{ ...draft.stages[0], contractualCommitment: true }],
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_STAGE",
    );
  });

  it("publishes, pauses, and rejects closed windows or arbitrary status jumps", () => {
    const now = new Date("2027-01-15T15:00:00.000Z");
    assert.equal(
      assertPromotionTransition({
        current: "DRAFT",
        target: "ACTIVE",
        adhesionClosesAt: null,
        referenceNow: now,
        stageCount: 3,
      }).changed,
      true,
    );
    assert.equal(
      assertPromotionTransition({
        current: "ACTIVE",
        target: "ACTIVE",
        adhesionClosesAt: null,
        referenceNow: now,
        stageCount: 3,
      }).changed,
      false,
    );
    assert.throws(
      () =>
        assertPromotionTransition({
          current: "ACTIVE",
          target: "ARCHIVED",
          adhesionClosesAt: null,
          referenceNow: now,
          stageCount: 3,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_TRANSITION",
    );
    assert.throws(
      () =>
        assertPromotionTransition({
          operation: "publish",
          current: "PAUSED",
          target: "ACTIVE",
          adhesionClosesAt: null,
          referenceNow: now,
          stageCount: 3,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_TRANSITION",
    );
    assert.equal(
      assertPromotionTransition({
        operation: "resume",
        current: "PAUSED",
        target: "ACTIVE",
        adhesionClosesAt: null,
        referenceNow: now,
        stageCount: 3,
      }).changed,
      true,
    );
    assert.throws(
      () =>
        assertPromotionTransition({
          current: "DRAFT",
          target: "ACTIVE",
          adhesionClosesAt: new Date("2027-01-01T00:00:00.000Z"),
          referenceNow: now,
          stageCount: 3,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_PUBLISH_WINDOW_CLOSED",
    );
    assert.throws(
      () => assertPromotionMutableDraft("ACTIVE", 0),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_NOT_DRAFT",
    );
  });

  it("rejects adhesions to inactive, paused, or expired promotions", () => {
    const now = new Date("2027-02-01T15:00:00.000Z");
    for (const status of ["DRAFT", "PAUSED", "EXPIRED", "ARCHIVED"] as const) {
      assert.throws(
        () =>
          assertPromotionAdhesionEligible({
            status,
            adhesionOpensAt: null,
            adhesionClosesAt: null,
            referenceNow: now,
          }),
        (error: unknown) => codeOf(error) === "BILLING_PROMOTION_NOT_ACTIVE",
      );
    }
    assert.throws(
      () =>
        assertPromotionAdhesionEligible({
          status: "ACTIVE",
          adhesionOpensAt: null,
          adhesionClosesAt: new Date("2027-02-01T15:00:00.000Z"),
          referenceNow: now,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_OUTSIDE_ADHESION_WINDOW",
    );
  });

  it("keeps the effective start when registration happened earlier", () => {
    const built = buildAdhesionConditions({
      promotionId: PROMOTION_ID,
      promotionCode: "ARGENTINA_LAUNCH_2027",
      termsVersion: "AR-2027-v1",
      billingPlanId: PLAN_ID,
      billingPlanCode: "LANZAMIENTO",
      referenceCurrency: "USD",
      referenceMonthlyAmount: "300.000000",
      stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
      effectiveStartOn: "2027-02-01",
    });
    assert.equal(built.calendar.effectiveStartOn, "2027-02-01");
    assert.equal(built.calendar.commitmentEndsOn, "2028-05-01");
    const parsed = parseStoredPromotionSnapshot(built.json, built.digest);
    assert.equal(parsed.calendar.paidPeriodStartsOn, "2027-05-01");
    assertPersistedCalendarMatches(parsed, built.calendar.stages);
    const mutated = { ...parsed, referenceMonthlyAmount: "1" };
    assert.notEqual(parseStoredPromotionSnapshot(built.json, built.digest).referenceMonthlyAmount, mutated.referenceMonthlyAmount);
    assert.throws(
      () => parseStoredPromotionSnapshot(JSON.stringify(mutated), built.digest),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_SNAPSHOT_INTEGRITY",
    );
  });

  it("replays the same adhesion key and rejects a second adhesion", () => {
    assert.equal(
      resolveAdhesionCreate({
        existingByKey: {
          companyId: COMPANY_A,
          promotionId: PROMOTION_ID,
          effectiveStartOn: "2027-02-01",
        },
        existingForPromotion: { id: "1" },
        companyId: COMPANY_A,
        promotionId: PROMOTION_ID,
        effectiveStartOn: "2027-02-01",
      }),
      "replay",
    );
    assert.throws(
      () =>
        resolveAdhesionCreate({
          existingByKey: {
            companyId: COMPANY_A,
            promotionId: PROMOTION_ID,
            effectiveStartOn: "2027-03-01",
          },
          existingForPromotion: null,
          companyId: COMPANY_A,
          promotionId: PROMOTION_ID,
          effectiveStartOn: "2027-02-01",
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
    );
    assert.throws(
      () =>
        resolveAdhesionCreate({
          existingByKey: null,
          existingForPromotion: { id: "1" },
          companyId: COMPANY_A,
          promotionId: PROMOTION_ID,
          effectiveStartOn: "2027-02-01",
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ADHESION_EXISTS",
    );
  });

  it("follows configured stage order instead of a fixed campaign path", () => {
    const stages = ARGENTINA_LAUNCH_2027_FIXTURE.stages;
    assert.equal(
      assertAdhesionTransition({
        from: "PENDING",
        to: "TRIAL",
        acceptanceResumeStatus: null,
        stages,
      }).acceptanceResumeStatus,
      null,
    );
    assert.throws(
      () =>
        assertAdhesionTransition({
          from: "PENDING",
          to: "COMPLETED",
          acceptanceResumeStatus: null,
          stages,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
    );
    assert.throws(
      () =>
        assertAdhesionTransition({
          from: "TRIAL",
          to: "PAID_COMMITMENT",
          acceptanceResumeStatus: null,
          stages,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
    );
    assert.equal(
      assertAdhesionTransition({
        from: "PAID_COMMITMENT",
        to: "COMPLETED",
        acceptanceResumeStatus: null,
        stages,
      }).acceptanceResumeStatus,
      null,
    );
    const paidOnly = [
      {
        stageOrder: 1,
        stageKind: "PAID_COMMITMENT" as const,
        periodCount: 3,
        contractualCommitment: true,
      },
    ];
    assert.equal(
      assertAdhesionTransition({
        from: "PENDING",
        to: "PAID_COMMITMENT",
        acceptanceResumeStatus: null,
        stages: paidOnly,
      }).acceptanceResumeStatus,
      null,
    );
    assert.throws(
      () =>
        assertAdhesionTransition({
          from: "PENDING",
          to: "TRIAL",
          acceptanceResumeStatus: null,
          stages: paidOnly,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
    );
  });

  it("returns from acceptance to the suspended stage", () => {
    const stages = ARGENTINA_LAUNCH_2027_FIXTURE.stages;
    assert.equal(
      assertAdhesionTransition({
        from: "TRIAL",
        to: "AWAITING_ACCEPTANCE",
        acceptanceResumeStatus: null,
        stages,
      }).acceptanceResumeStatus,
      "TRIAL",
    );
    assert.equal(
      assertAdhesionTransition({
        from: "AWAITING_ACCEPTANCE",
        to: "TRIAL",
        acceptanceResumeStatus: "TRIAL",
        stages,
      }).acceptanceResumeStatus,
      null,
    );
    assert.throws(
      () =>
        assertAdhesionTransition({
          from: "AWAITING_ACCEPTANCE",
          to: "PAID_COMMITMENT",
          acceptanceResumeStatus: "TRIAL",
          stages,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
    );
  });

  it("cancels only open adhesions and keeps acceptance idempotent", () => {
    const cancelled = assertAdhesionCancellation({
      from: "TRIAL",
      reason: "Cierre administrativo",
      idempotencyKey: "cancel-key-1",
      adhesionIdempotencyKey: "create-key-1",
    });
    assert.equal(cancelled.reason, "Cierre administrativo");
    assert.throws(
      () =>
        assertAdhesionCancellation({
          from: "COMPLETED",
          reason: "Cierre",
          idempotencyKey: "cancel-key-2",
          adhesionIdempotencyKey: "create-key-1",
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ADHESION_TERMINAL",
    );
    const acceptance = {
      adhesionId: "11111111-1111-4111-8111-111111111111",
      acceptedByUserId: USER_ID,
      termsVersion: "AR-2027-v1",
      conditionsDigest: "a".repeat(64),
    };
    assert.equal(
      resolveAcceptance({
        adhesionId: acceptance.adhesionId,
        adhesionStatus: "TRIAL",
        adhesionTermsVersion: acceptance.termsVersion,
        adhesionDigest: acceptance.conditionsDigest,
        adhesionSnapshotJson: "{}",
        acceptedByUserId: USER_ID,
        existingByKey: acceptance,
        existingForAdhesion: acceptance,
      }),
      "replay",
    );
    assert.throws(
      () =>
        resolveAcceptance({
          adhesionId: acceptance.adhesionId,
          adhesionStatus: "TRIAL",
          adhesionTermsVersion: acceptance.termsVersion,
          adhesionDigest: acceptance.conditionsDigest,
          adhesionSnapshotJson: "{}",
          acceptedByUserId: USER_ID,
          conditionsDigest: "b".repeat(64),
          existingByKey: null,
          existingForAdhesion: acceptance,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ACCEPTANCE_IMMUTABLE",
    );
    assert.throws(
      () =>
        resolveAcceptance({
          adhesionId: acceptance.adhesionId,
          adhesionStatus: "TRIAL",
          adhesionTermsVersion: acceptance.termsVersion,
          adhesionDigest: acceptance.conditionsDigest,
          adhesionSnapshotJson: "{}",
          acceptedByUserId: OTHER_USER,
          existingByKey: null,
          existingForAdhesion: acceptance,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ACCEPTANCE_CONFLICT",
    );
  });

  it("hides adhesions that belong to another company", () => {
    assert.doesNotThrow(() => assertSameCompany(COMPANY_A, COMPANY_A.toUpperCase()));
    assert.throws(
      () => assertSameCompany(COMPANY_A, COMPANY_B),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ADHESION_NOT_FOUND",
    );
  });
});
