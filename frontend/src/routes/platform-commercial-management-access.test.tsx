import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { getAdminNavItems } from "../utils/company-modules";

describe("platform commercial management access", () => {
  it("wires /platform/commercial behind FeatureRouteGuard in AppRoutes", () => {
    const routesFile = readFileSync(join(process.cwd(), "src/routes/AppRoutes.tsx"), "utf8");
    assert.match(routesFile, /path="\/platform\/commercial"/);
    assert.match(routesFile, /CommercialManagementPage/);
    assert.match(routesFile, /requirePlatformAdmin/);
  });

  it("exposes Gestión comercial only for platform superadmin", () => {
    assert.equal(
      getAdminNavItems({
        modules: [],
        permissions: ["company:settings:update"],
        isPlatformAdmin: true,
        modulesLoading: false,
      }).some((item) => item.path === "/platform/commercial"),
      true,
    );
    assert.equal(
      getAdminNavItems({
        modules: [],
        permissions: ["company:settings:update"],
        isPlatformAdmin: false,
        modulesLoading: false,
      }).some((item) => item.path === "/platform/commercial"),
      false,
    );
  });

  it("keeps legacy billing company redirect for subscriptions tab", () => {
    const redirectsFile = readFileSync(
      join(process.cwd(), "src/routes/platform-billing-redirects.tsx"),
      "utf8",
    );
    assert.match(redirectsFile, /LegacyCompanyCommercialRedirect/);
    assert.match(redirectsFile, /subscriptions/);
  });
});