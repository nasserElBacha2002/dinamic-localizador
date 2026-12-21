import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAdminNavItemActive } from "./admin-nav-active";
import type { AdminNavItem } from "./company-modules";

describe("admin nav active matching", () => {
  it("does not activate Configuración on Plan y facturación route", () => {
    const settingsCompany: AdminNavItem = {
      label: "Configuración",
      path: "/settings/company",
      section: "my_company",
      activePathExcludePrefixes: ["/settings/company/financial"],
    };

    assert.equal(isAdminNavItemActive("/settings/company", settingsCompany), true);
    assert.equal(isAdminNavItemActive("/settings/company/financial", settingsCompany), false);
    assert.equal(
      isAdminNavItemActive("/settings/company/financial", {
        label: "Plan y facturación",
        path: "/settings/company/financial",
        section: "my_company",
      }),
      true,
    );
  });
});