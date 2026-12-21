import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import { billingCommercialPromotionReconciliationService } from "./billing-commercial-promotion-reconciliation.service";

describe("billing-commercial-promotion-reconciliation.service", () => {
  it("requires an authorized actor user id", async () => {
    await assert.rejects(
      () =>
        billingCommercialPromotionReconciliationService.reconcileAdhesion({
          companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          adhesionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          actorUserId: "",
        }),
      (error: unknown) =>
        error instanceof AppError &&
        (error as AppError).code === "BILLING_PROMOTION_RECONCILIATION_ACTOR_REQUIRED",
    );
  });
});