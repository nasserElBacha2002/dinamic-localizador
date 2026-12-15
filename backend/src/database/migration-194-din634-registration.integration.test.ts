/**
 * DIN-634 Fase 3 — migration 194 bank-transfer registration flow constraint.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "./connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { assertIntegrationDdlAllowed } from "../test-helpers/integration-test-sql-guard";
import { isAnyEphemeralTestDatabaseName } from "../test-helpers/ephemeral-database-names";
import { applySqlScriptInTransaction, getAppliedMigrations } from "./run-migrations";
import { seedBillingLaunchPlan } from "../services/billing/billing-launch-plan.seed";
import { launchPlanFixedMonthlyUsd } from "../utils/billing/launch-plan-contract";
import { BILLING_LAUNCH_INCLUDED_SEAT_MAX, BILLING_LAUNCH_INCLUDED_SEAT_MIN } from "../constants/billing-launch-plan";
import { computePublicTrialRegistrationDigest, hashTrialVerificationToken } from "../utils/companies/public-trial-registration-idempotency";

const integrationDbEnabled = process.env.DINAMIC_TEST_SQL_ACTIVE === "true";
const ephemeralBillingDdlAllowed = process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";

if (process.env.RUN_DB_INTEGRATION_TESTS === "true") {
  if (!integrationDbEnabled) {
    describe("migration 194 DIN-634 integration gate", () => {
      it("refuses silent skip when ephemeral integration session is not configured", () => {
        throw new Error(
          "RUN_DB_INTEGRATION_TESTS=true requires DINAMIC_TEST_SQL_ACTIVE and din_test_<uuid> database env.",
        );
      });
    });
  } else if (!ephemeralBillingDdlAllowed) {
    describe("migration 194 DIN-634 billing DDL gate", () => {
      it("refuses silent skip when INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED is not true", () => {
        throw new Error(
          "INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED=true is required for migration 194 registration proofs.",
        );
      });
    });
  }
}

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const readRollback = (file: string): string =>
  readFileSync(join(migrationsDir, "rollback", file), "utf8");

const readMigration = (file: string): string =>
  readFileSync(join(migrationsDir, file), "utf8");

const assertFinancialTestDatabaseContext = async (): Promise<void> => {
  assertIntegrationDdlAllowed();
  const databaseName = String(
    (await getPool().request().query(`SELECT DB_NAME() AS database_name`)).recordset[0]
      ?.database_name ?? "",
  );
  assert.equal(isAnyEphemeralTestDatabaseName(databaseName), true);
  assert.notEqual(databaseName.toLowerCase(), "dinamic_attendance");
};

const readConstraintDefinition = async (name: string): Promise<string> => {
  const result = await getPool()
    .request()
    .input("name", sql.NVarChar(128), name)
    .query(`
    SELECT definition
    FROM sys.check_constraints
    WHERE name = @name
      AND parent_object_id = OBJECT_ID(N'dbo.company_registration_requests')
  `);
  return String(result.recordset[0]?.definition ?? "");
};

const deleteDin634Rb194Fixtures = async (): Promise<void> => {
  await getPool().request().query(`
    DELETE FROM dbo.company_registration_requests
    WHERE idempotency_key LIKE N'din634-rb194-%'
  `);
};

const describeMigration194 =
  integrationDbEnabled && ephemeralBillingDdlAllowed
    ? describeDatabaseIntegration
    : describe.skip;

describeMigration194("migration 194 DIN-634 registration bank transfer flow", () => {
  before(async () => {
    await setupDatabaseIntegration();
    await assertFinancialTestDatabaseContext();
  });

  after(async () => {
    await deleteDin634Rb194Fixtures();
    await teardownDatabaseIntegration();
  });

  it("is tracked by the integration migration runner", async () => {
    await assertFinancialTestDatabaseContext();
    const applied = await getAppliedMigrations(getPool());
    assert.ok(
      [...applied].some((name) => name.includes("194_company_registration_bank_transfer_flow")),
      "migration 194 must be applied on ephemeral integration databases",
    );
  });

  it("rollback 194 succeeds without bank transfer rows and can re-apply forward migration", async () => {
    await assertFinancialTestDatabaseContext();
    await deleteDin634Rb194Fixtures();
    const rows = await getPool().request().query(`
      SELECT COUNT(*) AS total
      FROM dbo.company_registration_requests
      WHERE registration_flow = N'CHECKOUT_BANK_TRANSFER'
    `);
    const total = Number(rows.recordset[0]?.total ?? 0);
    assert.equal(
      total,
      0,
      "rollback success proof requires no CHECKOUT_BANK_TRANSFER rows on the ephemeral database",
    );

    await applySqlScriptInTransaction(
      getPool(),
      readRollback("194_company_registration_bank_transfer_flow_rollback.sql"),
    );
    const rolledBack = await readConstraintDefinition(
      "CK_company_registration_requests_registration_flow",
    );
    assert.doesNotMatch(rolledBack, /CHECKOUT_BANK_TRANSFER/);

    await applySqlScriptInTransaction(
      getPool(),
      readMigration("194_company_registration_bank_transfer_flow.sql"),
      { registerMigrationName: "194_company_registration_bank_transfer_flow.sql" },
    );
    const restored = await readConstraintDefinition(
      "CK_company_registration_requests_registration_flow",
    );
    assert.match(restored, /CHECKOUT_BANK_TRANSFER/);
  });

  it("keeps status and simulation_outcome constraints alongside bank-transfer flow", async () => {
    await assertFinancialTestDatabaseContext();
    const statusDefinition = await readConstraintDefinition(
      "CK_company_registration_requests_status",
    );
    const simulationDefinition = await readConstraintDefinition(
      "CK_company_registration_requests_simulation_outcome",
    );
    const flowDefinition = await readConstraintDefinition(
      "CK_company_registration_requests_registration_flow",
    );
    assert.match(statusDefinition, /status/i);
    assert.match(simulationDefinition, /simulation_outcome/i);
    assert.match(flowDefinition, /CHECKOUT_BANK_TRANSFER/i);
    assert.match(flowDefinition, /CHECKOUT_SIMULATION/i);
    assert.match(flowDefinition, /FREE_TRIAL/i);
  });

  it("rollback 194 aborts when CHECKOUT_BANK_TRANSFER registration requests exist", async () => {
    await assertFinancialTestDatabaseContext();
    const pool = getPool();
    const launch = await seedBillingLaunchPlan({ strictInitialPrice: true });
    assert.ok(launch.priceId, "launch plan seed must expose a current price for rollback 194");
    const suffix = randomUUID().slice(0, 8);
    const key = `din634-rb194-${suffix}`.padEnd(12, "0");
    const email = `din634.rb194.${suffix}@test.local`;
    const amount = launchPlanFixedMonthlyUsd();
    const digest = computePublicTrialRegistrationDigest({
      companyName: `DIN634 Rollback194 ${suffix}`,
      defaultTimezone: "America/Argentina/Buenos_Aires",
      taxIdNormalized: String(Date.now()).padStart(11, "0").slice(-11),
      ownerName: "Owner",
      ownerEmail: email,
      billingPlanId: launch.planId,
      billingPlanTierId: launch.tierId,
      billingPlanPriceId: launch.priceId,
      amount,
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "REGULAR",
      seatMin: BILLING_LAUNCH_INCLUDED_SEAT_MIN,
      seatMax: BILLING_LAUNCH_INCLUDED_SEAT_MAX,
    });
    const id = randomUUID();
    try {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, id)
        .input("companyName", sql.NVarChar(200), `DIN634 Rollback194 ${suffix}`)
        .input("defaultTimezone", sql.NVarChar(80), "America/Argentina/Buenos_Aires")
        .input("ownerName", sql.NVarChar(150), "Owner")
        .input("ownerEmail", sql.NVarChar(255), email)
        .input("billingPlanId", sql.UniqueIdentifier, launch.planId)
        .input("billingPlanTierId", sql.UniqueIdentifier, launch.tierId)
        .input("billingPlanPriceId", sql.UniqueIdentifier, launch.priceId)
        .input("agreedAmount", sql.Decimal(18, 6), amount)
        .input("currency", sql.Char(3), "USD")
        .input("billingPeriod", sql.NVarChar(20), "MONTHLY")
        .input("priceKind", sql.NVarChar(20), "REGULAR")
        .input("seatMin", sql.Int, BILLING_LAUNCH_INCLUDED_SEAT_MIN)
        .input("seatMax", sql.Int, BILLING_LAUNCH_INCLUDED_SEAT_MAX)
        .input("commercialSnapshot", sql.NVarChar(sql.MAX), "{}")
        .input("idempotencyKey", sql.NVarChar(128), key)
        .input("requestDigest", sql.Char(64), digest)
        .input("taxId", sql.Char(11), String(Date.now() + 2).padStart(11, "0").slice(-11))
        .input(
          "tokenHash",
          sql.Char(64),
          hashTrialVerificationToken(randomBytes(32).toString("base64url")),
        )
        .input("tokenExpiresAt", sql.DateTime2, new Date(Date.now() + 60 * 60 * 1000))
        .input("offerValidatedAt", sql.DateTime2, new Date())
        .query(`
        INSERT INTO dbo.company_registration_requests (
          id, status, registration_flow, company_name, default_timezone, owner_name,
          owner_email_normalized, billing_plan_id, billing_plan_tier_id, billing_plan_price_id,
          agreed_amount, currency, billing_period, price_kind, seat_min, seat_max,
          commercial_snapshot, idempotency_key, request_digest, simulation_outcome,
          tax_id_normalized, owner_password_hash, email_verification_token_hash,
          email_verification_token_expires_at, offer_validated_at
        )
        VALUES (
          @id, N'PENDING_EMAIL_VERIFICATION', N'CHECKOUT_BANK_TRANSFER', @companyName, @defaultTimezone, @ownerName,
          @ownerEmail, @billingPlanId, @billingPlanTierId, @billingPlanPriceId,
          @agreedAmount, @currency, @billingPeriod, @priceKind, @seatMin, @seatMax,
          @commercialSnapshot, @idempotencyKey, @requestDigest, NULL,
          @taxId, NULL, @tokenHash, @tokenExpiresAt, @offerValidatedAt
        )
      `);

      await assert.rejects(
        () =>
          applySqlScriptInTransaction(
            pool,
            readRollback("194_company_registration_bank_transfer_flow_rollback.sql"),
          ),
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          assert.match(message, /50194|CHECKOUT_BANK_TRANSFER|Rollback blocked/i);
          return true;
        },
      );
    } finally {
      await deleteDin634Rb194Fixtures();
    }
  });
});