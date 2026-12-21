import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCommercialManagementHref,
  parseCommercialManagementTab,
  parsePlatformCompanyDetailTab,
  parsePlatformInfrastructureTab,
} from "./commercial-management-routes";

describe("commercial management routes", () => {
  it("parses commercial tabs with safe default", () => {
    assert.equal(parseCommercialManagementTab(null), "summary");
    assert.equal(parseCommercialManagementTab("finance"), "finance");
    assert.equal(parseCommercialManagementTab("invalid"), "summary");
  });

  it("builds commercial management hrefs with tab and company", () => {
    assert.equal(buildCommercialManagementHref({}), "/platform/commercial");
    assert.equal(
      buildCommercialManagementHref({ tab: "subscriptions", companyId: "co-1" }),
      "/platform/commercial?tab=subscriptions&companyId=co-1",
    );
  });

  it("parses platform company detail and infrastructure tabs", () => {
    assert.equal(parsePlatformCompanyDetailTab("contract"), "contract");
    assert.equal(parsePlatformInfrastructureTab("costs"), "costs");
  });
});