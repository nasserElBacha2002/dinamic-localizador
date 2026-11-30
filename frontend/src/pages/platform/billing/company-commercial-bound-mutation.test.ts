import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  companyCommercialResourceId,
  parseCompanyCommercialResourceId,
} from "./company-commercial-bound-mutation";

describe("company commercial bound resource id", () => {
  it("scopes agreements by company only", () => {
    const companyId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    assert.equal(companyCommercialResourceId(companyId), companyId);
  });

  it("scopes subscription mutations by company and subscription", () => {
    const companyId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const subscriptionId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    const resourceId = companyCommercialResourceId(companyId, subscriptionId);
    assert.equal(resourceId, `${companyId}:${subscriptionId}`);
    assert.deepEqual(parseCompanyCommercialResourceId(resourceId), {
      companyId,
      subscriptionId,
    });
  });
});