import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { BILLING_CATALOG_ADMIN_REPLAY_SNAPSHOT_MISSING } from "../../constants/billing-catalog-admin";
import { AppError } from "../../errors/app-error";
import {
  assertCatalogAdminReplaySnapshotPresent,
  loadCatalogAdminReplayByKey,
} from "./billing-catalog-admin-replay";
import { billingCatalogAdminRequestRepository } from "../../repositories/billing/billing-catalog-admin-request.repository";
import { setupUnitTestEnv } from "../../test-helpers/unit-test-env";

setupUnitTestEnv();

describe("catalog admin replay snapshot", () => {
  it("rejects replay when ledger row exists without result_snapshot", async () => {
    assert.throws(
      () => assertCatalogAdminReplaySnapshotPresent(null),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, BILLING_CATALOG_ADMIN_REPLAY_SNAPSHOT_MISSING);
        return true;
      },
    );
  });

  it("loadCatalogAdminReplayByKey throws instead of returning null for missing snapshot", async () => {
    const digest = "a".repeat(64);
    mock.method(billingCatalogAdminRequestRepository, "findByAdminRequestKey", async () => ({
      id: "r1",
      adminRequestKey: "k1",
      operation: "UPDATE_PLAN",
      idempotencyDigest: digest,
      entityType: "billing_plan",
      entityId: "p1",
      resultSnapshot: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    }));

    await assert.rejects(
      () => loadCatalogAdminReplayByKey("k1", digest),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, BILLING_CATALOG_ADMIN_REPLAY_SNAPSHOT_MISSING);
        return true;
      },
    );
  });
});