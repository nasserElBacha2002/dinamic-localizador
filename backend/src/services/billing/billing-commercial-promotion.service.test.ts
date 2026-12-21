import assert from "node:assert/strict";
import sql from "mssql";
import { afterEach, describe, it, mock } from "node:test";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingSubscriptionTermRepository } from "../../repositories/billing/billing-subscription-term.repository";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";
import {
  billingCommercialPromotionRuntime,
  billingCommercialPromotionService,
} from "./billing-commercial-promotion.service";
import { buildAdhesionConditions } from "../../utils/billing/billing-commercial-promotion-policy";
import { billingCommercialMutationLocksRuntime } from "../../utils/billing/billing-commercial-mutation-locks";

const COMPANY_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const COMPANY_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const USER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PLAN_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PROMOTION_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const ADHESION_ID = "11111111-1111-4111-8111-111111111111";
const SUBSCRIPTION_ID = "22222222-2222-4222-8222-222222222222";

const codeOf = (error: unknown): string => (error as AppError).code;

const activePromotion = () => ({
  id: PROMOTION_ID,
  promotionCode: "ARGENTINA_LAUNCH_2027",
  displayName: ARGENTINA_LAUNCH_2027_FIXTURE.displayName,
  description: null,
  status: "ACTIVE" as const,
  adhesionOpensAt: null,
  adhesionClosesAt: null,
  billingPlanId: PLAN_ID,
  referenceCurrency: "USD",
  referenceMonthlyAmount: "300",
  termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
  createdByUserId: USER_ID,
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
});

describe("billing commercial promotion service", () => {
  afterEach(() => {
    mock.reset();
  });

  const passthrough = () => {
    mock.method(billingCommercialPromotionRuntime, "withTransaction", async (work) =>
      work({} as sql.Transaction),
    );
    mock.method(billingCommercialPromotionRuntime, "lock", async () => undefined);
    mock.method(billingCommercialMutationLocksRuntime, "acquire", async () => undefined);
    mock.method(billingCommercialPromotionRepository, "userExists", async () => true);
    mock.method(companyRepository, "findById", async () => ({ id: COMPANY_A, status: "ACTIVE" }) as never);
    mock.method(userCompanyMembershipRepository, "findMembership", async () => ({
      companyId: COMPANY_A,
      status: "ACTIVE",
      role: "OWNER",
    }) as never);
    mock.method(billingSubscriptionRepository, "findById", async () => ({
      id: SUBSCRIPTION_ID,
      companyId: COMPANY_A,
      subscriptionStatus: "ACTIVE",
      billingPlanId: PLAN_ID,
      effectiveFrom: "2027-01-01T00:00:00.000Z",
      effectiveTo: null,
    }) as never);
    mock.method(billingSubscriptionTermRepository, "findActiveAtInTransaction", async () => ({
      billingPlanId: PLAN_ID,
      effectiveFrom: "2027-01-01",
      effectiveTo: null,
      commercialReference: null,
    }) as never);
    mock.method(billingSubscriptionTermRepository, "findActiveAt", async () => ({
      billingPlanId: PLAN_ID,
      effectiveFrom: "2027-01-01",
      effectiveTo: null,
      commercialReference: null,
    }) as never);
    mock.method(billingSubscriptionTermRepository, "listBySubscriptionId", async () => [
      {
        billingPlanId: PLAN_ID,
        effectiveFrom: "2027-01-01",
        effectiveTo: null,
        commercialReference: null,
      },
    ] as never);
    mock.method(billingCommercialPromotionAdhesionRepository, "listNonTerminalByCompany", async () => []);
  };

  it("rejects an invalid promotion before opening a transaction", async () => {
    mock.method(billingCommercialPromotionRuntime, "withTransaction", async () => {
      throw new Error("transaction must not open");
    });
    await assert.rejects(
      () =>
        billingCommercialPromotionService.createPromotion({
          promotionCode: "BAD CODE",
          displayName: "Nombre",
          billingPlanId: PLAN_ID,
          referenceCurrency: "USD",
          referenceMonthlyAmount: "300",
          termsVersion: "v1",
          stages: [],
          actorUserId: USER_ID,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_CODE",
    );
  });

  it("does not create an adhesion when the promotion is paused", async () => {
    passthrough();
    mock.method(billingCommercialPromotionAdhesionRepository, "findByIdempotencyKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "findByCompanyPromotion", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "insert", async () => {
      throw new Error("must not insert an adhesion");
    });
    mock.method(billingCommercialPromotionRepository, "findById", async () => ({
      ...activePromotion(),
      status: "PAUSED" as const,
    }));
    mock.method(billingCommercialPromotionRepository, "listStages", async () => [
      ...ARGENTINA_LAUNCH_2027_FIXTURE.stages,
    ]);
    await assert.rejects(
      () =>
        billingCommercialPromotionService.createAdhesion({
          companyId: COMPANY_A,
          promotionId: PROMOTION_ID,
          billingSubscriptionId: SUBSCRIPTION_ID,
          effectiveStartOn: "2027-02-01",
          actorUserId: USER_ID,
          idempotencyKey: "adhesion-key-1",
          referenceNow: new Date("2027-01-20T15:00:00.000Z"),
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_NOT_ACTIVE",
    );
  });

  it("keeps registration and effective start apart and audits the create", async () => {
    passthrough();
    const registeredAt = new Date("2027-01-20T15:00:00.000Z");
    const built = buildAdhesionConditions({
      promotionId: PROMOTION_ID,
      promotionCode: "ARGENTINA_LAUNCH_2027",
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      billingPlanId: PLAN_ID,
      billingPlanCode: "LANZAMIENTO",
      referenceCurrency: "USD",
      referenceMonthlyAmount: "300",
      stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
      effectiveStartOn: "2027-02-01",
    });
    let inserted: { adhesion: { effectiveStartOn: string; registeredAt: Date }; stages: unknown[] } | null =
      null;
    mock.method(billingCommercialPromotionAdhesionRepository, "findByIdempotencyKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "findByCompanyPromotion", async () => null);
    mock.method(billingCommercialPromotionRepository, "findById", async () => activePromotion());
    mock.method(billingCommercialPromotionRepository, "listStages", async () => [
      ...ARGENTINA_LAUNCH_2027_FIXTURE.stages,
    ]);
    mock.method(billingPlanRepository, "findByIdInTransaction", async () => ({
      id: PLAN_ID,
      planCode: "LANZAMIENTO",
      isActive: true,
    }) as never);
    mock.method(billingCommercialPromotionAdhesionRepository, "insert", async (_tx, input) => {
      inserted = input;
    });
    mock.method(billingCommercialPromotionAdhesionRepository, "insertEvent", async () => undefined);
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => ({
      id: ADHESION_ID,
      companyId: COMPANY_A,
      billingSubscriptionId: SUBSCRIPTION_ID,
      promotionId: PROMOTION_ID,
      termsVersion: ARGENTINA_LAUNCH_2027_FIXTURE.termsVersion,
      conditionsSnapshot: inserted?.adhesion ? built.json : built.json,
      conditionsDigest: built.digest,
      status: "PENDING" as const,
      acceptanceResumeStatus: null,
      effectiveStartOn: "2027-02-01",
      registeredAt: registeredAt.toISOString(),
      commitmentEndsOn: "2028-05-01",
      commitmentStartedOn: null,
      paidPeriodStartsOn: "2027-05-01",
      calendarEndsOn: "2028-05-01",
      idempotencyKey: "adhesion-key-1",
      createdByUserId: USER_ID,
      cancelledAt: null,
      cancelledByUserId: null,
      cancellationReason: null,
      cancellationIdempotencyKey: null,
      createdAt: registeredAt.toISOString(),
      updatedAt: registeredAt.toISOString(),
    }));
    mock.method(billingCommercialPromotionAdhesionRepository, "listStages", async () => built.calendar.stages);
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => null);

    const result = await billingCommercialPromotionService.createAdhesion({
      companyId: COMPANY_A,
      promotionId: PROMOTION_ID,
      billingSubscriptionId: SUBSCRIPTION_ID,
      effectiveStartOn: "2027-02-01",
      registeredAt,
      actorUserId: USER_ID,
      idempotencyKey: "adhesion-key-1",
      referenceNow: registeredAt,
    });

    assert.equal(result.idempotentReplay, false);
    assert.equal(inserted?.adhesion.effectiveStartOn, "2027-02-01");
    assert.equal(inserted?.adhesion.registeredAt.toISOString(), registeredAt.toISOString());
    assert.equal(result.record.calendarDate, "2027-01-20");
    assert.equal(result.record.stageOnReferenceDate.position, "BEFORE_START");
    assert.equal(result.record.conditions.calendar.commitmentEndsOn, "2028-05-01");
  });

  it("returns not found for another company's adhesion", async () => {
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => null);
    await assert.rejects(
      () =>
        billingCommercialPromotionService.getAdhesion({
          companyId: COMPANY_B,
          adhesionId: ADHESION_ID,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ADHESION_NOT_FOUND",
    );
  });

  it("rejects an invalid transition and a conflicting acceptance snapshot", async () => {
    passthrough();
    const adhesion = {
      id: ADHESION_ID,
      companyId: COMPANY_A,
      promotionId: PROMOTION_ID,
      termsVersion: "AR-2027-v1",
      conditionsSnapshot: "{}",
      conditionsDigest: "a".repeat(64),
      status: "PENDING" as const,
      acceptanceResumeStatus: null,
      effectiveStartOn: "2027-02-01",
      registeredAt: "2027-01-20T15:00:00.000Z",
      commitmentEndsOn: "2028-05-01",
      commitmentStartedOn: null,
      paidPeriodStartsOn: "2027-05-01",
      calendarEndsOn: "2028-05-01",
      idempotencyKey: "adhesion-key-1",
      createdByUserId: USER_ID,
      cancelledAt: null,
      cancelledByUserId: null,
      cancellationReason: null,
      cancellationIdempotencyKey: null,
      createdAt: "2027-01-20T15:00:00.000Z",
      updatedAt: "2027-01-20T15:00:00.000Z",
    };
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => adhesion);
    mock.method(billingCommercialPromotionAdhesionRepository, "findEventByKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "listStages", async () => [
      ...ARGENTINA_LAUNCH_2027_FIXTURE.stages.map((stage) => ({
        ...stage,
        startsOn: "2027-02-01",
        endsOn: "2027-03-01",
      })),
    ]);
    mock.method(billingCommercialPromotionAdhesionRepository, "updateStatus", async () => {
      throw new Error("must not update status");
    });
    await assert.rejects(
      () =>
        billingCommercialPromotionService.transitionAdhesion({
          companyId: COMPANY_A,
          adhesionId: ADHESION_ID,
          toStatus: "COMPLETED",
          actorUserId: USER_ID,
          idempotencyKey: "transition-key-1",
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
    );

    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "insertAcceptance", async () => {
      throw new Error("must not insert acceptance");
    });
    const built = buildAdhesionConditions({
      promotionId: PROMOTION_ID,
      promotionCode: "OTHER",
      termsVersion: "AR-2027-v1",
      billingPlanId: PLAN_ID,
      billingPlanCode: "LANZAMIENTO",
      referenceCurrency: "USD",
      referenceMonthlyAmount: "1",
      stages: [
        {
          stageOrder: 1,
          stageKind: "PAID_COMMITMENT",
          periodCount: 1,
          contractualCommitment: true,
        },
      ],
      effectiveStartOn: "2027-02-01",
    });
    await assert.rejects(
      () =>
        billingCommercialPromotionService.recordAcceptance({
          companyId: COMPANY_A,
          adhesionId: ADHESION_ID,
          acceptedByUserId: USER_ID,
          idempotencyKey: "accept-key-1",
          termsVersion: "AR-2027-v1",
          conditionsSnapshot: built.snapshot,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ACCEPTANCE_IMMUTABLE",
    );
  });

  it("requires company authority and a current snapshot to accept", async () => {
    passthrough();
    const built = buildAdhesionConditions({
      promotionId: PROMOTION_ID,
      promotionCode: "ARGENTINA_LAUNCH_2027",
      termsVersion: "AR-2027-v1",
      billingPlanId: PLAN_ID,
      billingPlanCode: "LANZAMIENTO",
      referenceCurrency: "USD",
      referenceMonthlyAmount: "300",
      stages: ARGENTINA_LAUNCH_2027_FIXTURE.stages,
      effectiveStartOn: "2027-02-01",
      cancellationPolicy: { kind: "NONE" },
    });
    const digest = built.digest;
    const adhesion = {
      id: ADHESION_ID,
      companyId: COMPANY_A,
      billingSubscriptionId: SUBSCRIPTION_ID,
      promotionId: PROMOTION_ID,
      termsVersion: "AR-2027-v1",
      conditionsSnapshot: built.json,
      conditionsDigest: digest,
      status: "AWAITING_ACCEPTANCE" as const,
      acceptanceResumeStatus: "TRIAL" as const,
      effectiveStartOn: "2027-02-01",
      registeredAt: "2027-02-01T15:00:00.000Z",
      commitmentEndsOn: "2028-05-01",
      commitmentStartedOn: null,
      paidPeriodStartsOn: "2027-05-01",
      calendarEndsOn: "2028-05-01",
      idempotencyKey: "adhesion-key-1",
      createdByUserId: USER_ID,
      cancelledAt: null,
      cancelledByUserId: null,
      cancellationReason: null,
      cancellationIdempotencyKey: null,
      createdAt: "2027-02-01T15:00:00.000Z",
      updatedAt: "2027-02-01T15:00:00.000Z",
    };
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => adhesion);
    mock.method(billingCommercialPromotionAdhesionRepository, "findEventByKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "insertAcceptance", async () => undefined);
    mock.method(billingCommercialPromotionAdhesionRepository, "insertEvent", async () => undefined);
    mock.method(
      billingCommercialPromotionAdhesionRepository,
      "listStages",
      async () => built.calendar.stages,
    );
    mock.method(
      billingCommercialPromotionAdhesionRepository,
      "setCommitmentStartedOnIfEmpty",
      async () => undefined,
    );
    mock.method(userCompanyMembershipRepository, "findMembership", async () => null);
    await assert.rejects(
      () =>
        billingCommercialPromotionService.recordAcceptance({
          companyId: COMPANY_A,
          adhesionId: ADHESION_ID,
          acceptedByUserId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
          idempotencyKey: "accept-key-outsider",
          termsVersion: "AR-2027-v1",
          conditionsDigest: digest,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ACCEPTANCE_FORBIDDEN",
    );

    mock.method(userCompanyMembershipRepository, "findMembership", async () => ({
      companyId: COMPANY_A,
      status: "ACTIVE",
      role: "READ_ONLY",
    }) as never);
    mock.method(companyRepository, "findById", async () => ({ id: COMPANY_A, status: "ACTIVE" }) as never);
    await assert.rejects(
      () =>
        billingCommercialPromotionService.recordAcceptance({
          companyId: COMPANY_A,
          adhesionId: ADHESION_ID,
          acceptedByUserId: USER_ID,
          idempotencyKey: "accept-key-readonly",
          termsVersion: "AR-2027-v1",
          conditionsDigest: digest,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ACCEPTANCE_FORBIDDEN",
    );

    mock.method(userCompanyMembershipRepository, "findMembership", async () => ({
      companyId: COMPANY_A,
      status: "ACTIVE",
      role: "OWNER",
    }) as never);
    let storedDigest = "";
    let recorded = false;
    mock.method(billingCommercialPromotionAdhesionRepository, "insertAcceptance", async (_tx, input) => {
      storedDigest = input.conditionsDigest;
      recorded = true;
    });
    mock.method(billingCommercialPromotionAdhesionRepository, "findAcceptanceByAdhesion", async () =>
      recorded
        ? {
            id: "22222222-2222-4222-8222-222222222222",
            companyId: COMPANY_A,
            adhesionId: ADHESION_ID,
            acceptedByUserId: USER_ID,
            acceptedAt: "2027-02-02T15:00:00.000Z",
            termsVersion: "AR-2027-v1",
            conditionsSnapshot: built.json,
            conditionsDigest: digest,
            idempotencyKey: "accept-key-owner",
          }
        : null,
    );
    const accepted = await billingCommercialPromotionService.recordAcceptance({
      companyId: COMPANY_A,
      adhesionId: ADHESION_ID,
      acceptedByUserId: USER_ID,
      idempotencyKey: "accept-key-owner",
      termsVersion: "AR-2027-v1",
      conditionsDigest: digest,
    });
    assert.equal(accepted.idempotentReplay, false);
    assert.equal(storedDigest, digest);
    await assert.rejects(
      () =>
        billingCommercialPromotionService.recordAcceptance({
          companyId: COMPANY_A,
          adhesionId: ADHESION_ID,
          acceptedByUserId: USER_ID,
          idempotencyKey: "accept-key-stale",
          termsVersion: "v0",
          conditionsDigest: digest,
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_ACCEPTANCE_IMMUTABLE",
    );
  });

  it("does not treat a matching status or another actor as an idempotent replay", async () => {
    passthrough();
    const adhesion = {
      id: ADHESION_ID,
      companyId: COMPANY_A,
      promotionId: PROMOTION_ID,
      termsVersion: "AR-2027-v1",
      conditionsSnapshot: "{}",
      conditionsDigest: "a".repeat(64),
      status: "TRIAL" as const,
      acceptanceResumeStatus: null,
      effectiveStartOn: "2027-02-01",
      registeredAt: "2027-02-01T15:00:00.000Z",
      commitmentEndsOn: "2028-05-01",
      commitmentStartedOn: null,
      paidPeriodStartsOn: "2027-05-01",
      calendarEndsOn: "2028-05-01",
      idempotencyKey: "adhesion-key-1",
      createdByUserId: USER_ID,
      cancelledAt: null,
      cancelledByUserId: null,
      cancellationReason: null,
      cancellationIdempotencyKey: null,
      createdAt: "2027-02-01T15:00:00.000Z",
      updatedAt: "2027-02-01T15:00:00.000Z",
    };
    mock.method(billingCommercialPromotionAdhesionRepository, "findById", async () => adhesion);
    mock.method(billingCommercialPromotionAdhesionRepository, "findEventByKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "updateStatus", async () => {
      throw new Error("must not update");
    });
    await assert.rejects(
      () =>
        billingCommercialPromotionService.transitionAdhesion({
          companyId: COMPANY_A,
          adhesionId: ADHESION_ID,
          toStatus: "TRIAL",
          actorUserId: USER_ID,
          idempotencyKey: "transition-new-key",
          referenceNow: new Date("2027-02-02T15:00:00.000Z"),
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
    );
    mock.method(billingCommercialPromotionAdhesionRepository, "findEventByKey", async () => ({
      adhesionId: ADHESION_ID,
      eventType: "STATUS_CHANGED",
      toStatus: "TRIAL",
      actorUserId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    }));
    await assert.rejects(
      () =>
        billingCommercialPromotionService.transitionAdhesion({
          companyId: COMPANY_A,
          adhesionId: ADHESION_ID,
          toStatus: "TRIAL",
          actorUserId: USER_ID,
          idempotencyKey: "transition-other-actor",
          referenceNow: new Date("2027-02-02T15:00:00.000Z"),
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
    );
  });

  it("refuses a new adhesion when the commercial plan is inactive", async () => {
    passthrough();
    mock.method(billingCommercialPromotionAdhesionRepository, "findByIdempotencyKey", async () => null);
    mock.method(billingCommercialPromotionAdhesionRepository, "findByCompanyPromotion", async () => null);
    mock.method(billingCommercialPromotionRepository, "findById", async () => activePromotion());
    mock.method(billingCommercialPromotionRepository, "listStages", async () => [
      ...ARGENTINA_LAUNCH_2027_FIXTURE.stages,
    ]);
    mock.method(billingPlanRepository, "findByIdInTransaction", async () => ({
      id: PLAN_ID,
      planCode: "LANZAMIENTO",
      isActive: false,
    }) as never);
    mock.method(billingCommercialPromotionAdhesionRepository, "insert", async () => {
      throw new Error("must not insert");
    });
    await assert.rejects(
      () =>
        billingCommercialPromotionService.createAdhesion({
          companyId: COMPANY_A,
          promotionId: PROMOTION_ID,
          billingSubscriptionId: SUBSCRIPTION_ID,
          effectiveStartOn: "2027-02-01",
          actorUserId: USER_ID,
          idempotencyKey: "adhesion-inactive-plan",
          referenceNow: new Date("2027-02-01T15:00:00.000Z"),
        }),
      (error: unknown) => codeOf(error) === "BILLING_PROMOTION_PLAN_INACTIVE",
    );
  });
});
