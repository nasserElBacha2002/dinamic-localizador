import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { QueryClient } from "@tanstack/react-query";
import {
  billingFinancialAuthScope,
  billingFinancialQueryKeys,
  invalidateBillingFinancialQueries,
} from "./billing-financial-query-keys";

describe("billing financial query cache", () => {
  it("isolates cached obligations between auth scopes", async () => {
    const client = new QueryClient();
    const scopeA = billingFinancialAuthScope("user-a", true);
    const scopeB = billingFinancialAuthScope("user-b", true);
    const query = { limit: 20, offset: 0 };
    client.setQueryData(billingFinancialQueryKeys.obligations(scopeA, query), {
      items: [{ obligation: { id: "secret" } }],
      total: 1,
    });
    assert.equal(client.getQueryData(billingFinancialQueryKeys.obligations(scopeB, query)), undefined);
  });

  it("invalidates scoped list, summary and detail after payment mutations", async () => {
    const client = new QueryClient();
    const auth = billingFinancialAuthScope("user-a", true);
    const companyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const obligationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const listQuery = { limit: 20, offset: 0 };
    client.setQueryData(billingFinancialQueryKeys.obligations(auth, listQuery), { items: [], total: 0 });
    client.setQueryData(billingFinancialQueryKeys.summary(auth, companyId), { companyId });
    client.setQueryData(billingFinancialQueryKeys.detail(auth, companyId, obligationId), {
      obligation: { id: obligationId },
    });

    await invalidateBillingFinancialQueries(client, auth, { companyId });

    const obligationsState = client.getQueryState(billingFinancialQueryKeys.obligations(auth, listQuery));
    const summaryState = client.getQueryState(billingFinancialQueryKeys.summary(auth, companyId));
    const detailState = client.getQueryState(
      billingFinancialQueryKeys.detail(auth, companyId, obligationId),
    );
    assert.equal(obligationsState?.isInvalidated, true);
    assert.equal(summaryState?.isInvalidated, true);
    assert.equal(detailState?.isInvalidated, true);
  });

  it("isolates platform suspension history between auth scopes", () => {
    const client = new QueryClient();
    const scopeA = billingFinancialAuthScope("user-a", true);
    const scopeB = billingFinancialAuthScope("user-b", true);
    const companyId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    client.setQueryData(billingFinancialQueryKeys.suspensions(scopeA, companyId), {
      active: { startedAt: "secret" },
    });
    assert.equal(client.getQueryData(billingFinancialQueryKeys.suspensions(scopeB, companyId)), undefined);
  });
});