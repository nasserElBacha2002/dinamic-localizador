import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import { assertCancellationRequestReplayPayload } from "./billing-commercial-promotion-cancellation-replay";

describe("billing commercial promotion cancellation replay", () => {
  it("restores stored penalty preview and validates reason", () => {
    const penaltyPreview = {
      phase: "TRIAL_NO_COMMITMENT" as const,
      policy: { kind: "NONE" as const },
      requiresAdministrativeResolution: false,
      contractCurrency: "USD",
      settlementCurrency: null,
      totalPenaltyAmount: null,
      breakdown: [],
      remainingPaidMonths: 0,
      consumedBonifiedMonths: 0,
      completedPaidMonths: 0,
    };
    const result = assertCancellationRequestReplayPayload({
      event: {
        id: "e1",
        companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        adhesionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        eventType: "CANCELLATION_REQUESTED",
        fromStatus: "TRIAL",
        toStatus: "TRIAL",
        actorUserId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        occurredAt: new Date("2027-02-01T12:00:00.000Z"),
        idempotencyKey: "key-1",
        payloadJson: JSON.stringify({ reason: "Motivo original", penaltyPreview }),
      },
      adhesionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      actorUserId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      reason: "Motivo original",
    });
    assert.equal(result.phase, "TRIAL_NO_COMMITMENT");
    assert.throws(
      () =>
        assertCancellationRequestReplayPayload({
          event: {
            id: "e1",
            companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            adhesionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            eventType: "CANCELLATION_REQUESTED",
            fromStatus: "TRIAL",
            toStatus: "TRIAL",
            actorUserId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            occurredAt: new Date("2027-02-01T12:00:00.000Z"),
            idempotencyKey: "key-1",
            payloadJson: JSON.stringify({ reason: "Motivo original", penaltyPreview }),
          },
          adhesionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          actorUserId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          reason: "Otro motivo",
        }),
      (error: unknown) => (error as AppError).code === "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
    );
  });
});