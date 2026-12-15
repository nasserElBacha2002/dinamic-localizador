import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  companyFinancialPortalAuthScope,
  companyFinancialPortalSummaryKey,
} from "./company-financial-portal-query-keys";

describe("company financial portal query keys", () => {
  it("isolates cache by user, company, role and permissions", () => {
    const ownerAllowed = companyFinancialPortalAuthScope("user-a", "company-a", "OWNER", true);
    const ownerDenied = companyFinancialPortalAuthScope("user-a", "company-a", "OWNER", false);
    const otherUser = companyFinancialPortalAuthScope("user-b", "company-a", "OWNER", true);
    const ownerSummary = companyFinancialPortalSummaryKey(ownerAllowed);
    const deniedSummary = companyFinancialPortalSummaryKey(ownerDenied);
    const otherSummary = companyFinancialPortalSummaryKey(otherUser);
    assert.notDeepEqual(ownerSummary, deniedSummary);
    assert.notDeepEqual(ownerSummary, otherSummary);
  });
});