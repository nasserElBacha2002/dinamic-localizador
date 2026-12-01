/**
 * DIN-465 R2 — additional SQL concurrency scenarios.
 */
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { employeeService } from "../employees/employee.service";
import { billingCatalogService } from "./billing-catalog.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import { billingNegotiatedContractService } from "./billing-negotiated-contract.service";
import { billingCompanyExemptionRepository } from "../../repositories/billing/billing-company-exemption.repository";
import { companySettingsRepository } from "../../repositories/companies/company-settings.repository";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import {
  createIntegrationFixtureTracker,
  sweepFixtureCompaniesByPrefix,
} from "../../test-helpers/integration-cleanup";
import { createPlatformCompanyFixture } from "../../test-helpers/platform-company-fixture";
import { uniqueCommercialPhone } from "../../test-helpers/commercial-operational-workday-fixture";
import { env } from "../../config/env";

describeDatabaseIntegration("commercial seat quota round 2 concurrency", () => {
  const fixtures = createIntegrationFixtureTracker();
  let previousGlobalMode: (typeof env)["COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE"];
  let actorUserId = "";

  before(async () => {
    previousGlobalMode = env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE;
    env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = "ENFORCE";
    await setupDatabaseIntegration();
    const { userRepository } = await import("../../repositories/identity/user.repository");
    const { resolveIntegrationPlatformAdminEmail } = await import(
      "../../test-helpers/integration-platform-admin"
    );
    const admin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(admin);
    actorUserId = admin.id;
  });

  after(async () => {
    try {
      env.COMMERCIAL_SEAT_QUOTA_GLOBAL_MODE = previousGlobalMode;
    } finally {
      try {
        await fixtures.cleanup();
      } finally {
        try {
          await sweepFixtureCompaniesByPrefix();
        } finally {
          await teardownDatabaseIntegration();
        }
      }
    }
  });

  it("concurrent imports respect a single remaining seat", async () => {
    const suffix = randomUUID().slice(0, 8);
    const fixture = await createPlatformCompanyFixture({
      name: `Ext quota ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `r2imp-${suffix}@test.local` },
    });
    const companyId = fixture.data.company.id;
    fixtures.trackCompany(companyId);
    await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
    const plan = await billingCatalogService.createPlan({
      planCode: `R2IMP_${suffix}`,
      displayName: "R2 import",
      planKind: "CUSTOM",
    });
    await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      initialTerms: {
        agreedAmount: "50",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 1,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });

    const importAName = "Import A";
    const importBName = "Import B";
    const results = await Promise.allSettled([
      employeeService.createManyForImport(companyId, [
        { name: importAName, phoneNumber: uniqueCommercialPhone(), employeeType: "fijo" },
      ], null),
      employeeService.createManyForImport(companyId, [
        { name: importBName, phoneNumber: uniqueCommercialPhone(), employeeType: "fijo" },
      ], null),
    ]);
    const successes = results.filter((r) => r.status === "fulfilled");
    const failures = results.filter((r) => r.status === "rejected");
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    const rejected = failures[0] as PromiseRejectedResult;
    assert.ok(rejected.reason instanceof AppError);
    assert.equal((rejected.reason as AppError).code, "COMMERCIAL_SEAT_LIMIT_EXCEEDED");

    const active = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT name FROM dbo.employees WHERE company_id = @companyId AND active = 1
      `);
    assert.equal(active.recordset.length, 1);
    const persistedName = String(active.recordset[0]?.name ?? "");
    assert.ok(persistedName === importAName || persistedName === importBName);
    const rejectedName = persistedName === importAName ? importBName : importAName;
    const rejectedRows = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("name", sql.NVarChar(150), rejectedName)
      .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND name = @name`);
    assert.equal(Number(rejectedRows.recordset[0]?.c ?? 0), 0);

    const ledger = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT decision, mutation_persisted, reason_code
        FROM dbo.commercial_seat_quota_events
        WHERE company_id = @companyId
      `);
    assert.ok(ledger.recordset.some((r) => r.decision === "REJECTED" && r.reason_code === "SEAT_LIMIT_EXCEEDED"));
  });

  it("records ledger entries for ENFORCE rejection without persisting mutation", async () => {
    const suffix = randomUUID().slice(0, 8);
    const fixture = await createPlatformCompanyFixture({
      name: `Finite ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `r2led-${suffix}@test.local` },
    });
    const companyId = fixture.data.company.id;
    fixtures.trackCompany(companyId);
    await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
    const plan = await billingCatalogService.createPlan({
      planCode: `R2LED_${suffix}`,
      displayName: "Ledger",
      planKind: "CUSTOM",
    });
    await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      initialTerms: {
        agreedAmount: "50",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 1,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });
    await employeeService.create(companyId, {
      name: "Only",
      phoneNumber: uniqueCommercialPhone(),
      employeeType: "fijo",
    });
    await assert.rejects(
      () =>
        employeeService.create(companyId, {
          name: "Overflow",
          phoneNumber: uniqueCommercialPhone(),
          employeeType: "fijo",
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === "COMMERCIAL_SEAT_LIMIT_EXCEEDED",
    );
    const events = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT TOP 5 decision, mutation_persisted, reason_code
        FROM dbo.commercial_seat_quota_events
        WHERE company_id = @companyId
        ORDER BY occurred_at DESC
      `);
    assert.ok(events.recordset.some((r) => r.decision === "REJECTED" && r.mutation_persisted === false));
  });

  it("concurrent contractual seat increase vs hire does not leave partial employee", async () => {
    const suffix = randomUUID().slice(0, 8);
    const fixture = await createPlatformCompanyFixture({
      name: `Ext quota ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `r2ctr-${suffix}@test.local` },
    });
    const companyId = fixture.data.company.id;
    fixtures.trackCompany(companyId);
    await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
    const plan = await billingCatalogService.createPlan({
      planCode: `R2CTR_${suffix}`,
      displayName: "Contract race",
      planKind: "CUSTOM",
    });
    const sub = await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      initialTerms: {
        agreedAmount: "50",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 1,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });
    await employeeService.create(companyId, {
      name: "Filled",
      phoneNumber: uniqueCommercialPhone(),
      employeeType: "fijo",
    });

    let releaseStart!: () => void;
    const startTogether = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const racePhone = uniqueCommercialPhone();

    const pending = Promise.allSettled([
      (async () => {
        await startTogether;
        return billingNegotiatedContractService.modifyContractualTerms({
          companyId,
          subscriptionId: sub.id,
          agreedAmount: "50",
          currency: "USD",
          billingPeriod: "MONTHLY",
          seatMin: 1,
          seatMax: 2,
          effectiveFrom: new Date("2026-06-01T00:00:00.000Z"),
          actorUserId,
        });
      })(),
      (async () => {
        await startTogether;
        return employeeService.create(companyId, {
          name: "Race",
          phoneNumber: racePhone,
          employeeType: "fijo",
        });
      })(),
    ]);
    releaseStart();
    const results = await pending;

    const [contractResult, hireResult] = results;
    assert.ok(
      contractResult.status === "fulfilled" || hireResult.status === "fulfilled",
      "at least one concurrent operation must succeed",
    );

    const capacity = await getPool()
      .request()
      .input("subId", sql.UniqueIdentifier, sub.id)
      .query(`
        SELECT TOP 1 seat_max FROM dbo.billing_subscription_terms
        WHERE billing_subscription_id = @subId
        ORDER BY effective_from DESC
      `);
    assert.equal(Number(capacity.recordset[0]?.seat_max ?? 0), 2);

    const active = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`SELECT COUNT(*) AS n FROM dbo.employees WHERE company_id = @companyId AND active = 1`);
    const count = Number(active.recordset[0]?.n ?? 0);

    if (hireResult.status === "fulfilled") {
      assert.equal(contractResult.status, "fulfilled");
      assert.equal(count, 2);
    } else {
      assert.equal(hireResult.status, "rejected");
      assert.ok(hireResult.reason instanceof AppError);
      assert.equal(hireResult.reason.code, "COMMERCIAL_SEAT_LIMIT_EXCEEDED");
      assert.equal(count, 1);
      const raceRow = await getPool()
        .request()
        .input("companyId", sql.UniqueIdentifier, companyId)
        .input("phone", sql.NVarChar(30), racePhone)
        .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND phone_number = @phone`);
      assert.equal(Number(raceRow.recordset[0]?.c ?? 0), 0);
    }

    const ledger = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT decision, mutation_persisted, reason_code FROM dbo.commercial_seat_quota_events
        WHERE company_id = @companyId
      `);
    if (hireResult.status === "rejected") {
      assert.ok(
        ledger.recordset.some(
          (row) => row.decision === "REJECTED" && row.mutation_persisted === false && row.reason_code === "SEAT_LIMIT_EXCEEDED",
        ),
      );
    }
  });

  it("rejects hire when permanent exemption grant races a second active employee", async () => {
    const suffix = randomUUID().slice(0, 8);
    const fixture = await createPlatformCompanyFixture({
      name: `Exempt race ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `r2ex-${suffix}@test.local` },
    });
    const companyId = fixture.data.company.id;
    fixtures.trackCompany(companyId);
    await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
    const plan = await billingCatalogService.createPlan({
      planCode: `R2EX_${suffix}`,
      displayName: "Exempt race",
      planKind: "CUSTOM",
    });
    await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      initialTerms: {
        agreedAmount: "50",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 1,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });
    await employeeService.create(companyId, {
      name: "First seat",
      phoneNumber: uniqueCommercialPhone(),
      employeeType: "fijo",
    });

    let releaseStart!: () => void;
    const startTogether = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const hirePhone = uniqueCommercialPhone();
    const pending = Promise.allSettled([
      (async () => {
        await startTogether;
        return billingCompanyExemptionRepository.insertPermanentIfAbsent({
          companyId,
          exemptionReason: "Concurrent exemption test",
          createdSource: "DISPOSABLE_SEED",
          createdByUserId: actorUserId,
        });
      })(),
      (async () => {
        await startTogether;
        return employeeService.create(companyId, {
          name: "During exemption",
          phoneNumber: hirePhone,
          employeeType: "fijo",
        });
      })(),
    ]);
    releaseStart();
    const results = await pending;

    assert.ok(results.some((r) => r.status === "fulfilled"));
    const exemption = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`
        SELECT COUNT(*) AS c FROM dbo.billing_company_exemptions
        WHERE company_id = @companyId AND is_permanent = 1 AND expires_at IS NULL
      `);
    assert.equal(Number(exemption.recordset[0]?.c ?? 0), 1);

    const hire = results[1];
    const active = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND active = 1`);
  const activeCount = Number(active.recordset[0]?.c ?? 0);
    if (hire.status === "rejected") {
      assert.ok(hire.reason instanceof AppError);
      assert.equal(activeCount, 1);
      const hireRow = await getPool()
        .request()
        .input("companyId", sql.UniqueIdentifier, companyId)
        .input("phone", sql.NVarChar(30), hirePhone)
        .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND phone_number = @phone`);
      assert.equal(Number(hireRow.recordset[0]?.c ?? 0), 0);
    } else {
      assert.equal(activeCount, 2);
    }
  });

  it("serializes quota mode flip against concurrent hire at capacity", async () => {
    const suffix = randomUUID().slice(0, 8);
    const fixture = await createPlatformCompanyFixture({
      name: `Mode flip ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      owner: { name: "Owner", email: `r2mode-${suffix}@test.local` },
    });
    const companyId = fixture.data.company.id;
    fixtures.trackCompany(companyId);
    await companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "ENFORCE");
    const plan = await billingCatalogService.createPlan({
      planCode: `R2MOD_${suffix}`,
      displayName: "Mode flip",
      planKind: "CUSTOM",
    });
    await billingSubscriptionService.createAdminSubscription({
      companyId,
      billingPlanId: plan.id,
      subscriptionStatus: "ACTIVE",
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      initialTerms: {
        agreedAmount: "50",
        currency: "USD",
        billingPeriod: "MONTHLY",
        seatMin: 1,
        seatMax: 1,
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    });
    await employeeService.create(companyId, {
      name: "Only active",
      phoneNumber: uniqueCommercialPhone(),
      employeeType: "fijo",
    });

    let releaseStart!: () => void;
    const startTogether = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    const hirePhone = uniqueCommercialPhone();
    const pending = Promise.allSettled([
      (async () => {
        await startTogether;
        return companySettingsRepository.updateCommercialSeatQuotaMode(companyId, "OBSERVE");
      })(),
      (async () => {
        await startTogether;
        return employeeService.create(companyId, {
          name: "During mode change",
          phoneNumber: hirePhone,
          employeeType: "fijo",
        });
      })(),
    ]);
    releaseStart();
    const results = await pending;

    assert.ok(results.some((r) => r.status === "fulfilled"));
    const modeRow = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`SELECT commercial_seat_quota_mode FROM dbo.company_settings WHERE company_id = @companyId`);
    assert.equal(String(modeRow.recordset[0]?.commercial_seat_quota_mode), "OBSERVE");

    const hire = results[1];
    const active = await getPool()
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND active = 1`);
    const activeCount = Number(active.recordset[0]?.c ?? 0);
    if (hire.status === "rejected") {
      assert.ok(hire.reason instanceof AppError);
      assert.equal(hire.reason.code, "COMMERCIAL_SEAT_LIMIT_EXCEEDED");
      assert.equal(activeCount, 1);
      const orphan = await getPool()
        .request()
        .input("companyId", sql.UniqueIdentifier, companyId)
        .input("phone", sql.NVarChar(30), hirePhone)
        .query(`SELECT COUNT(*) AS c FROM dbo.employees WHERE company_id = @companyId AND phone_number = @phone`);
      assert.equal(Number(orphan.recordset[0]?.c ?? 0), 0);
    } else {
      assert.equal(activeCount, 2);
    }
  });

});