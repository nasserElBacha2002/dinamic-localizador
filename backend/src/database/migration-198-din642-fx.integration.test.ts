/**
 * DIN-642 Fase 2 — migration 198 FX quotes and obligation settlement columns.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "./connection";
import { applySqlScriptInTransaction, stripLegacyDatabaseUse } from "./run-migrations";
import { isDatabaseIntegrationEnabled } from "../test-helpers/integration-test";
import { assertIntegrationDdlAllowed } from "../test-helpers/integration-test-sql-guard";
import {
  activateEphemeralBillingExemptionDatabase,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../test-helpers/ephemeral-billing-exemption-database";
import { assertEphemeralBillingDatabaseName } from "../test-helpers/ephemeral-database-names";

const integrationDbEnabled = isDatabaseIntegrationEnabled();
const ephemeralBillingDdlAllowed = process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const ephemeralEnabled = integrationDbEnabled && ephemeralBillingDdlAllowed;
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const readScript = (name: string): string =>
  stripLegacyDatabaseUse(readFileSync(join(migrationsDir, name), "utf8"));

const readRollback = (name: string): string =>
  stripLegacyDatabaseUse(readFileSync(join(migrationsDir, "rollback", name), "utf8"));

const FX_ACTOR_USER_ID = "00000000-0000-4000-8000-000000000099";

const seedFxActor = async (pool: sql.ConnectionPool): Promise<void> => {
  await pool
    .request()
    .input("userId", sql.UniqueIdentifier, FX_ACTOR_USER_ID)
    .query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE id = @userId)
      BEGIN
        INSERT INTO dbo.users (id, name, email, password_hash, role, active)
        VALUES (@userId, N'FX198', N'fx198@test.local', N'hash', N'ADMIN', 1);
      END
    `);
};

const withEphemeralBillingDb = (
  title: string,
  register: (getPoolFn: () => sql.ConnectionPool) => void,
): void => {
  describeEphemeral(title, () => {
    let handle: EphemeralBillingExemptionHandle;

    before(async () => {
      handle = await createEphemeralBillingExemptionDatabase();
      await activateEphemeralBillingExemptionDatabase(handle);
    });

    after(async () => {
      if (handle) {
        await destroyEphemeralBillingExemptionDatabase(handle);
      }
    });

    register(() => getPool());
  });
};

withEphemeralBillingDb("migration 198 backfill with movements", (poolRef) => {
  it("copies contract snapshot to settlement without changing amounts", async () => {
    const pool = poolRef();
    const databaseName = String(
      (await pool.request().query(`SELECT DB_NAME() AS database_name`)).recordset[0]?.database_name ?? "",
    );
    assertIntegrationDdlAllowed();
    assertEphemeralBillingDatabaseName(databaseName);

    await applySqlScriptInTransaction(pool, readRollback("198_billing_fx_quotes_and_obligation_settlement_rollback.sql"));

    const companyId = randomUUID();
    const subscriptionId = randomUUID();
    const termId = randomUUID();
    const obligationId = randomUUID();
    const userId = randomUUID();
    const movementId = randomUUID();

    await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("subscriptionId", sql.UniqueIdentifier, subscriptionId)
      .input("termId", sql.UniqueIdentifier, termId)
      .input("obligationId", sql.UniqueIdentifier, obligationId)
      .input("userId", sql.UniqueIdentifier, userId)
      .input("movementId", sql.UniqueIdentifier, movementId)
      .query(`
        INSERT INTO dbo.companies (id, name, default_timezone, status)
        VALUES (@companyId, N'M198 backfill', N'America/Argentina/Buenos_Aires', N'ACTIVE');

        INSERT INTO dbo.users (id, name, email, password_hash, role, active)
        VALUES (@userId, N'm198', N'm198@test.local', N'x', N'ADMIN', 1);

        INSERT INTO dbo.billing_plans (id, plan_code, display_name, plan_kind, is_active, created_at, updated_at)
        VALUES (NEWID(), N'M198_PLAN', N'M198', N'CUSTOM', 1, SYSUTCDATETIME(), SYSUTCDATETIME());

        DECLARE @planId UNIQUEIDENTIFIER = (SELECT TOP 1 id FROM dbo.billing_plans WHERE plan_code = N'M198_PLAN');

        INSERT INTO dbo.billing_subscriptions (
          id, company_id, billing_plan_id, subscription_status, effective_from, created_at, updated_at
        )
        VALUES (@subscriptionId, @companyId, @planId, N'ACTIVE', '2030-01-01', SYSUTCDATETIME(), SYSUTCDATETIME());

        INSERT INTO dbo.billing_subscription_terms (
          id, billing_subscription_id, agreed_amount, currency, billing_period,
          seat_min, seat_max, effective_from, contract_kind, created_at, updated_at
        )
        VALUES (
          @termId, @subscriptionId, 250.500000, N'USD', N'MONTHLY',
          1, 10, '2030-01-01', N'STANDARD_PAID', SYSUTCDATETIME(), SYSUTCDATETIME()
        );

        INSERT INTO dbo.billing_financial_obligations (
          id, company_id, billing_subscription_id, billing_subscription_term_id,
          contract_period_start, contract_period_end,
          snapshot_agreed_amount, snapshot_currency, due_at, created_by_user_id
        )
        VALUES (
          @obligationId, @companyId, @subscriptionId, @termId,
          '2030-01-01', '2030-02-01',
          250.500000, N'USD', '2030-01-15', @userId
        );

        INSERT INTO dbo.billing_financial_transfer_movements (
          id, company_id, billing_financial_obligation_id, movement_kind, amount, currency,
          effective_at, bank_transfer_reference, idempotency_key, recorded_by_user_id
        )
        VALUES (
          @movementId, @companyId, @obligationId, N'PAYMENT', 100.000000, N'USD',
          '2030-01-10', N'REF-M198', N'm198-pay-1', @userId
        );
      `);

    const before = await pool.request().input("obligationId", sql.UniqueIdentifier, obligationId).query(`
      SELECT
        CONVERT(VARCHAR(40), snapshot_agreed_amount) AS snapshot_agreed_amount,
        snapshot_currency
      FROM dbo.billing_financial_obligations
      WHERE id = @obligationId
    `);
    const snapshotAmount = String(before.recordset[0]?.snapshot_agreed_amount);

    await applySqlScriptInTransaction(pool, readScript("198_billing_fx_quotes_and_obligation_settlement.sql"));

    const after = await pool.request().input("obligationId", sql.UniqueIdentifier, obligationId).query(`
      SELECT
        CONVERT(VARCHAR(40), snapshot_agreed_amount) AS snapshot_agreed_amount,
        CONVERT(VARCHAR(40), settlement_agreed_amount) AS settlement_agreed_amount,
        snapshot_currency,
        settlement_currency,
        fx_quote_id
      FROM dbo.billing_financial_obligations
      WHERE id = @obligationId
    `);
    const row = after.recordset[0];
    assert.equal(String(row?.snapshot_agreed_amount), snapshotAmount);
    assert.equal(String(row?.settlement_agreed_amount), snapshotAmount);
    assert.equal(row?.snapshot_currency, "USD");
    assert.equal(row?.settlement_currency, "USD");
    assert.equal(row?.fx_quote_id, null);
  });
});

withEphemeralBillingDb("migration 198 rollback blocked when quotes exist", (poolRef) => {
  it("throws when FX quotes would be destroyed", async () => {
    const pool = poolRef();
    await seedFxActor(pool);

    await pool
      .request()
      .input("id", sql.UniqueIdentifier, randomUUID())
      .input("userId", sql.UniqueIdentifier, FX_ACTOR_USER_ID)
      .query(`
        INSERT INTO dbo.billing_fx_quotes (id, from_currency, to_currency, rate, source, effective_at, created_by_user_id)
        VALUES (@id, 'USD', 'ARS', 1500, N'ADMIN_REGISTERED', SYSUTCDATETIME(), @userId);
      `);

    await assert.rejects(
      () =>
        applySqlScriptInTransaction(
          pool,
          readRollback("198_billing_fx_quotes_and_obligation_settlement_rollback.sql"),
        ),
      /blocked|THROW|FX quotes/i,
    );
  });
});

withEphemeralBillingDb("migration 198 rollback on empty ephemeral DB", (poolRef) => {
  it("drops settlement columns and reapplies migration 198", async () => {
    const pool = poolRef();
    await applySqlScriptInTransaction(pool, readRollback("198_billing_fx_quotes_and_obligation_settlement_rollback.sql"));

    const cols = await pool.request().query(`
      SELECT COL_LENGTH('dbo.billing_financial_obligations', 'settlement_agreed_amount') AS settlement_col;
    `);
    assert.equal(cols.recordset[0]?.settlement_col, null);

    await applySqlScriptInTransaction(pool, readScript("198_billing_fx_quotes_and_obligation_settlement.sql"));
  });
});

withEphemeralBillingDb("migration 198 FX quote and obligation guards", (poolRef) => {
  it("rejects non-positive FX rates, quote updates, and inconsistent converted obligations", async () => {
    const pool = poolRef();
    await seedFxActor(pool);

    await assert.rejects(async () => {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, randomUUID())
        .input("userId", sql.UniqueIdentifier, FX_ACTOR_USER_ID)
        .query(`
          INSERT INTO dbo.billing_fx_quotes (id, from_currency, to_currency, rate, source, effective_at, created_by_user_id)
          VALUES (@id, 'USD', 'ARS', 0, N'ADMIN_REGISTERED', SYSUTCDATETIME(), @userId);
        `);
    });

    const quoteId = randomUUID();
    const effectiveAt = new Date("2028-01-15T12:00:00.000Z");
    await pool
      .request()
      .input("id", sql.UniqueIdentifier, quoteId)
      .input("userId", sql.UniqueIdentifier, FX_ACTOR_USER_ID)
      .input("effectiveAt", sql.DateTime2, effectiveAt)
      .query(`
        INSERT INTO dbo.billing_fx_quotes (id, from_currency, to_currency, rate, source, effective_at, created_by_user_id)
        VALUES (@id, 'USD', 'ARS', 10.00000000, N'ADMIN_REGISTERED', @effectiveAt, @userId);
      `);

    await assert.rejects(async () => {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, quoteId)
        .query(`UPDATE dbo.billing_fx_quotes SET rate = 11 WHERE id = @id`);
    });

    const companyId = randomUUID();
    const subscriptionId = randomUUID();
    const termId = randomUUID();
    const obligationId = randomUUID();
    const userId = randomUUID();

    await pool
      .request()
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("subscriptionId", sql.UniqueIdentifier, subscriptionId)
      .input("termId", sql.UniqueIdentifier, termId)
      .input("obligationId", sql.UniqueIdentifier, obligationId)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.companies (id, name, default_timezone, status)
        VALUES (@companyId, N'M198 guard', N'America/Argentina/Buenos_Aires', N'ACTIVE');

        INSERT INTO dbo.users (id, name, email, password_hash, role, active)
        VALUES (@userId, N'm198g', N'm198g@test.local', N'x', N'ADMIN', 1);

        INSERT INTO dbo.billing_plans (id, plan_code, display_name, plan_kind, is_active, created_at, updated_at)
        VALUES (NEWID(), N'M198G_PLAN', N'M198G', N'CUSTOM', 1, SYSUTCDATETIME(), SYSUTCDATETIME());

        DECLARE @planId UNIQUEIDENTIFIER = (SELECT TOP 1 id FROM dbo.billing_plans WHERE plan_code = N'M198G_PLAN');

        INSERT INTO dbo.billing_subscriptions (
          id, company_id, billing_plan_id, subscription_status, effective_from, created_at, updated_at
        )
        VALUES (@subscriptionId, @companyId, @planId, N'ACTIVE', '2030-01-01', SYSUTCDATETIME(), SYSUTCDATETIME());

        INSERT INTO dbo.billing_subscription_terms (
          id, billing_subscription_id, agreed_amount, currency, billing_period,
          seat_min, seat_max, effective_from, contract_kind, created_at, updated_at
        )
        VALUES (
          @termId, @subscriptionId, 100.000000, N'USD', N'MONTHLY',
          1, 10, '2030-01-01', N'STANDARD_PAID', SYSUTCDATETIME(), SYSUTCDATETIME()
        );
      `);

    await assert.rejects(async () => {
      await pool
        .request()
        .input("obligationId", sql.UniqueIdentifier, obligationId)
        .input("companyId", sql.UniqueIdentifier, companyId)
        .input("subscriptionId", sql.UniqueIdentifier, subscriptionId)
        .input("termId", sql.UniqueIdentifier, termId)
        .input("userId", sql.UniqueIdentifier, userId)
        .input("quoteId", sql.UniqueIdentifier, quoteId)
        .input("effectiveAt", sql.DateTime2, effectiveAt)
        .query(`
          INSERT INTO dbo.billing_financial_obligations (
            id, company_id, billing_subscription_id, billing_subscription_term_id,
            contract_period_start, contract_period_end,
            snapshot_agreed_amount, snapshot_currency,
            settlement_agreed_amount, settlement_currency,
            fx_quote_id, fx_quote_rate, fx_quote_source, fx_quote_effective_at, fx_rounding_policy,
            due_at, created_by_user_id
          )
          VALUES (
            @obligationId, @companyId, @subscriptionId, @termId,
            '2030-01-01', '2030-02-01',
            100.000000, N'USD',
            999.000000, N'ARS',
            @quoteId, 10.00000000, N'ADMIN_REGISTERED', @effectiveAt, N'HALF_UP_2DP_ARS',
            '2030-01-15', @userId
          );
        `);
    }, /FX snapshot|CHECK|THROW/i);

    await assert.rejects(async () => {
      await pool
        .request()
        .input("obligationId", sql.UniqueIdentifier, randomUUID())
        .input("companyId", sql.UniqueIdentifier, companyId)
        .input("subscriptionId", sql.UniqueIdentifier, subscriptionId)
        .input("termId", sql.UniqueIdentifier, termId)
        .input("userId", sql.UniqueIdentifier, userId)
        .input("quoteId", sql.UniqueIdentifier, quoteId)
        .input("effectiveAt", sql.DateTime2, effectiveAt)
        .query(`
          INSERT INTO dbo.billing_financial_obligations (
            id, company_id, billing_subscription_id, billing_subscription_term_id,
            contract_period_start, contract_period_end,
            snapshot_agreed_amount, snapshot_currency,
            settlement_agreed_amount, settlement_currency,
            fx_quote_id, fx_quote_rate, fx_quote_source, fx_quote_effective_at, fx_rounding_policy,
            due_at, created_by_user_id
          )
          VALUES (
            @obligationId, @companyId, @subscriptionId, @termId,
            '2030-01-01', '2030-02-01',
            100.000000, N'USD',
            1000.000000, N'ARS',
            @quoteId, 99.00000000, N'ADMIN_REGISTERED', @effectiveAt, NULL,
            '2030-01-15', @userId
          );
        `);
    }, /CHECK|fx_rounding|THROW/i);
  });
});