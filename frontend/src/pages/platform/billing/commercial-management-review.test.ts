import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildCommercialManagementHref } from "./commercial-management-routes";
import { buildLegacyInfrastructureRedirectPath } from "../../../routes/platform-billing-redirect-paths";

describe("commercial management review fixes", () => {
  it("syncs subscriptions and finance through shared companyId query param", () => {
    assert.equal(
      buildCommercialManagementHref({ tab: "subscriptions", companyId: "co-9" }),
      "/platform/commercial?tab=subscriptions&companyId=co-9",
    );
    assert.equal(
      buildCommercialManagementHref({ tab: "finance", companyId: "co-9" }),
      "/platform/commercial?tab=finance&companyId=co-9",
    );
  });

  it("uses shared companyId in finance without remount keys that drop mutation intents", () => {
    const managementPage = readFileSync(
      join(process.cwd(), "src/pages/platform/billing/CommercialManagementPage.tsx"),
      "utf8",
    );
    assert.doesNotMatch(managementPage, /key=\{`commercial-subscriptions-\$\{companyId/);
    assert.doesNotMatch(managementPage, /key=\{`commercial-finance-\$\{companyId/);
    assert.match(managementPage, /onCompanyFilterChange=\{setCompanyId\}/);
    assert.match(managementPage, /keepMounted=\{false\}/);
  });

  it("uses shared company-commercial mutation intent store", () => {
    const commercialPage = readFileSync(
      join(process.cwd(), "src/pages/platform/billing/CompanyCommercialPage.tsx"),
      "utf8",
    );
    assert.match(commercialPage, /useCompanyCommercialMutationIntent/);
  });

  it("uses shared commercial catalog mutation intent store", () => {
    const catalogPage = readFileSync(
      join(process.cwd(), "src/pages/platform/billing/CommercialCatalogPage.tsx"),
      "utf8",
    );
    assert.match(catalogPage, /useCommercialCatalogMutationIntent/);
  });

  it("resets company-scoped visual state when companyId changes", () => {
    const commercialPage = readFileSync(
      join(process.cwd(), "src/pages/platform/billing/CompanyCommercialPage.tsx"),
      "utf8",
    );
    const financeSection = readFileSync(
      join(process.cwd(), "src/pages/platform/billing/CompanyFinancialAdminSection.tsx"),
      "utf8",
    );
    assert.match(commercialPage, /resetCompanyScopedVisualState/);
    assert.match(commercialPage, /\[companyId, resetCompanyScopedVisualState\]/);
    assert.match(financeSection, /\[effectiveCompanyId, resetCompanyScopedUi\]/);
  });

  it("uses url-controlled company scope without effect sync in CompanyCommercialPage", () => {
    const commercialPage = readFileSync(
      join(process.cwd(), "src/pages/platform/billing/CompanyCommercialPage.tsx"),
      "utf8",
    );
    assert.match(commercialPage, /urlControlled/);
    assert.doesNotMatch(commercialPage, /setCompanyId\(initialCompanyId\)/);
    assert.doesNotMatch(commercialPage, /useEffect\(\(\) => \{\s*setCompanyId/);
  });

  it("counts active promotions via existing promotions hook with backend-safe limit", () => {
    const summaryPanel = readFileSync(
      join(process.cwd(), "src/pages/platform/billing/CommercialManagementSummaryPanel.tsx"),
      "utf8",
    );
    assert.match(summaryPanel, /useCommercialPromotions\("ACTIVE", 0, 1/);
    assert.match(summaryPanel, /promotionsQuery\.data\?\.total/);
    assert.doesNotMatch(summaryPanel, /limit: 200/);
    assert.doesNotMatch(summaryPanel, /Indicadores disponibles/);
  });

  it("preserves foreign search params on infrastructure legacy redirect", () => {
    assert.equal(
      buildLegacyInfrastructureRedirectPath("/platform/servers", "?foo=bar&legacy=1"),
      "/platform/infrastructure?foo=bar&legacy=1&tab=servers",
    );
  });

  it("does not render global finance panel on platform companies list", () => {
    const companiesPage = readFileSync(
      join(process.cwd(), "src/pages/platform/PlatformCompaniesPage.tsx"),
      "utf8",
    );
    assert.doesNotMatch(companiesPage, /CompanyFinancialAdminSection/);
  });
});