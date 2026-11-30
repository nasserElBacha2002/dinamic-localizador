import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CatalogMutationIntentLockedError,
  createBillingAdminRequestIntent,
  createBillingAdminRequestKey,
  stableCatalogPayloadDigest,
} from "./billing-commercial-admin-request-key";

describe("billing commercial adminRequestKey", () => {
  it("generates stable key within a mutation intent", () => {
    const intent = createBillingAdminRequestIntent();
    const scope = {
      operation: "UPDATE_PLAN" as const,
      resourceId: "plan-1",
      payload: { displayName: "Pro" },
    };
    const a = intent.begin(scope);
    const b = intent.begin(scope);
    assert.equal(a, b);
    intent.release();
    const c = intent.begin(scope);
    assert.notEqual(a, c);
  });

  it("issues a new key when normalized payload changes after settlement", () => {
    const intent = createBillingAdminRequestIntent();
    const first = intent.begin({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "A" },
    });
    intent.markSettled();
    const second = intent.begin({
      operation: "UPDATE_PLAN",
      resourceId: "plan-1",
      payload: { displayName: "B" },
    });
    assert.notEqual(first, second);
  });

  it("keeps the same key on uncertain outcome and identical payload retry", () => {
    const intent = createBillingAdminRequestIntent();
    const scope = {
      operation: "PUBLISH_PRICE" as const,
      resourceId: "tier-1",
      payload: { amount: "99.00", currency: "USD" },
    };
    const first = intent.begin(scope);
    intent.markInFlight();
    intent.markUncertain();
    const retry = intent.begin(scope);
    assert.equal(first, retry);
    assert.equal(intent.outcome, "uncertain");
  });

  it("refuses a new payload while outcome is uncertain", () => {
    const intent = createBillingAdminRequestIntent();
    intent.begin({
      operation: "UPDATE_TIER",
      resourceId: "tier-9",
      payload: { sortOrder: 1 },
    });
    intent.markInFlight();
    intent.markUncertain();
    assert.throws(
      () =>
        intent.begin({
          operation: "UPDATE_TIER",
          resourceId: "tier-9",
          payload: { sortOrder: 2 },
        }),
      CatalogMutationIntentLockedError,
    );
  });

  it("does not clear while locked", () => {
    const intent = createBillingAdminRequestIntent();
    const scope = {
      operation: "CREATE_PLAN" as const,
      resourceId: "new",
      payload: { planCode: "P1" },
    };
    const key = intent.begin(scope);
    intent.markUncertain();
    intent.clear();
    assert.equal(intent.key, key);
    assert.equal(intent.outcome, "uncertain");
  });

  it("reuses key on identical scoped retries after payload digest match", () => {
    const intent = createBillingAdminRequestIntent();
    const payload = { sortOrder: 2, isActive: true };
    const digestA = stableCatalogPayloadDigest(payload);
    const digestB = stableCatalogPayloadDigest({ isActive: true, sortOrder: 2 });
    assert.equal(digestA, digestB);
    const keyA = intent.begin({
      operation: "UPDATE_TIER",
      resourceId: "tier-9",
      payload,
    });
    const keyB = intent.begin({
      operation: "UPDATE_TIER",
      resourceId: "tier-9",
      payload: { isActive: true, sortOrder: 2 },
    });
    assert.equal(keyA, keyB);
  });

  it("returns the exact bound scope and adminRequestKey for uncertain retries", () => {
    const intent = createBillingAdminRequestIntent();
    const scope = {
      operation: "CREATE_TIER" as const,
      resourceId: "plan-77",
      payload: { tierCode: "T1", seatMin: 1 },
    };
    const adminRequestKey = intent.begin(scope);
    intent.markInFlight();
    intent.markUncertain();
    assert.deepEqual(intent.getBoundMutation(), {
      ...scope,
      adminRequestKey,
    });
    intent.release();
    assert.equal(intent.getBoundMutation(), null);
  });

  it("keeps keys within backend max length", () => {
    const key = createBillingAdminRequestKey("billing-catalog-admin-mutation-with-long-scope");
    assert.ok(key.length <= 128);
    assert.ok(key.length >= 8);
  });
});