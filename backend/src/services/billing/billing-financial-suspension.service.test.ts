import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { billingFinancialSuspensionService } from "./billing-financial-suspension.service";

describe("billing financial suspension service", () => {
  it("builds public and detailed suspension views from active record", () => {
    const active = {
      id: "11111111-1111-1111-1111-111111111111",
      companyId: "22222222-2222-2222-2222-222222222222",
      suspensionCause: "AUTOMATIC_DELINQUENCY" as const,
      origin: "AUTOMATIC_SYSTEM" as const,
      startedAt: "2030-02-01T00:00:00.000Z",
      resolvedAt: null,
      resolutionCause: null,
      adminActorUserId: null,
      createdAt: "2030-02-01T00:00:00.000Z",
      updatedAt: "2030-02-01T00:00:00.000Z",
      obligations: [
        {
          suspensionId: "11111111-1111-1111-1111-111111111111",
          companyId: "22222222-2222-2222-2222-222222222222",
          obligationId: "33333333-3333-3333-3333-333333333333",
          snapshotPendingBalance: "25.000000",
          snapshotCurrency: "USD",
          snapshotDueAt: "2030-01-20T00:00:00.000Z",
        },
      ],
    };
    assert.deepEqual(billingFinancialSuspensionService.buildPublicView(active), {
      active: true,
      startedAt: active.startedAt,
    });
    const detailed = billingFinancialSuspensionService.buildDetailedView(active);
    assert.equal(detailed.obligations.length, 1);
    assert.equal(detailed.obligations[0].pendingBalance, "25.000000");
  });
});