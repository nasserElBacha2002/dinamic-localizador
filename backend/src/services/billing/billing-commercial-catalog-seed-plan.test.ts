import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { BILLING_TRIAL_PLAN_CODE, defaultTrialLocationMax, defaultTrialSeatMax } from "../../constants/billing-trial";
import {
  CommercialCatalogSeedError,
  assertCommercialCatalogPurgeAllowed,
  buildTrialPublicMarketing,
  resolveCommercialCatalogSeedAction,
} from "./billing-commercial-catalog-seed-plan";

const plan = (overrides: Partial<Parameters<typeof resolveCommercialCatalogSeedAction>[0]["plan"]> = {}) => ({
  id: "p1",
  planCode: "LANZAMIENTO",
  displayName: "Plan Lanzamiento",
  isActive: true,
  isPublicForNewSubscription: true,
  referenced: true,
  ...overrides,
});

describe("commercial catalog seed plan", () => {
  it("keeps the trial and custom codes as the public offer", () => {
    assert.equal(
      resolveCommercialCatalogSeedAction({
        plan: plan({ planCode: BILLING_TRIAL_PLAN_CODE, referenced: true }),
        mode: "local",
        purgeUnreferenced: true,
      }),
      "upsert-public",
    );
    assert.equal(
      resolveCommercialCatalogSeedAction({
        plan: plan({ planCode: "PLAN_A_MEDIDA", referenced: false }),
        mode: "production",
        purgeUnreferenced: false,
      }),
      "upsert-public",
    );
  });

  it("unpublishes other plans in production without deactivating them", () => {
    assert.equal(
      resolveCommercialCatalogSeedAction({
        plan: plan(),
        mode: "production",
        purgeUnreferenced: false,
      }),
      "unpublish",
    );
    assert.equal(
      resolveCommercialCatalogSeedAction({
        plan: plan({ isPublicForNewSubscription: false }),
        mode: "production",
        purgeUnreferenced: false,
      }),
      "unchanged",
    );
  });

  it("deactivates unpublished local plans and deletes only unreferenced ones when asked", () => {
    assert.equal(
      resolveCommercialCatalogSeedAction({
        plan: plan({ referenced: true }),
        mode: "local",
        purgeUnreferenced: true,
      }),
      "unpublish-and-deactivate",
    );
    assert.equal(
      resolveCommercialCatalogSeedAction({
        plan: plan({ referenced: false }),
        mode: "local",
        purgeUnreferenced: true,
      }),
      "delete-unreferenced",
    );
    assert.equal(
      resolveCommercialCatalogSeedAction({
        plan: plan({ isActive: false, isPublicForNewSubscription: false }),
        mode: "local",
        purgeUnreferenced: false,
      }),
      "unchanged",
    );
  });

  it("rejects destructive cleanup in production", () => {
    assert.throws(
      () =>
        assertCommercialCatalogPurgeAllowed({
          mode: "production",
          purgeUnreferenced: true,
          nodeEnv: "production",
        }),
      (error: unknown) => {
        assert.ok(error instanceof CommercialCatalogSeedError);
        assert.match(error.message, /PURGE_FORBIDDEN_IN_PRODUCTION/);
        return true;
      },
    );
    assert.throws(
      () =>
        assertCommercialCatalogPurgeAllowed({
          mode: "local",
          purgeUnreferenced: true,
          nodeEnv: "production",
        }),
      /PURGE_FORBIDDEN_IN_PRODUCTION/,
    );
  });

  it("aligns published trial copy with the effective trial limits", () => {
    const marketing = buildTrialPublicMarketing();
    assert.equal(marketing.displayName, "Prueba gratuita");
    assert.match(marketing.marketingFeatures.join(" "), new RegExp(`Hasta ${defaultTrialSeatMax()} colaboradores`));
    assert.match(
      marketing.marketingFeatures.join(" "),
      new RegExp(`Hasta ${defaultTrialLocationMax()} ubicaciones`),
    );
    assert.match(marketing.marketingDrive, /sin tarjeta/i);
    assert.equal(
      marketing.marketingFeatures.some((feature) => /sin tarjeta/i.test(feature)),
      false,
    );
  });

  it("publishes 12 collaborators and 4 locations without trial limit overrides", () => {
    const childEnv: NodeJS.ProcessEnv = { ...process.env, RUN_DB_INTEGRATION_TESTS: "false" };
    delete childEnv.PUBLIC_TRIAL_SEAT_MAX;
    delete childEnv.PUBLIC_TRIAL_LOCATION_MAX;

    execFileSync(process.execPath, [
      "--import", "tsx",
      "--import", require.resolve("../../test-helpers/preload-test-env"),
      "--eval", `
        const assert = require("node:assert/strict");
        const { defaultTrialSeatMax, defaultTrialLocationMax } = require("../../constants/billing-trial.ts");
        const { buildTrialPublicMarketing } = require("./billing-commercial-catalog-seed-plan.ts");

        assert.equal(defaultTrialSeatMax(), 12);
        assert.equal(defaultTrialLocationMax(), 4);
        const { marketingFeatures } = buildTrialPublicMarketing();
        assert.ok(marketingFeatures.includes("Hasta 12 colaboradores"));
        assert.ok(marketingFeatures.includes("Hasta 4 ubicaciones operativas"));
      `,
    ], { cwd: __dirname, env: childEnv });
  });
});
