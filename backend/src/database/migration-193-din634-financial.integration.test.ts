/**
 * DIN-634 Fase 1.1 — migration 193 financial obligations and transfer movements.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import sql from "mssql";
import { getPool } from "./connection";
import {
  getAppliedMigrations,
  applySqlScriptInTransaction,
  stripLegacyDatabaseUse,
} from "./run-migrations";
import { isDatabaseIntegrationEnabled } from "../test-helpers/integration-test";
import { assertIntegrationDdlAllowed } from "../test-helpers/integration-test-sql-guard";
import {
  activateEphemeralBillingExemptionDatabase,
  assertEphemeralBillingExemptionTestsAllowed,
  createEphemeralBillingExemptionDatabase,
  destroyEphemeralBillingExemptionDatabase,
  type EphemeralBillingExemptionHandle,
} from "../test-helpers/ephemeral-billing-exemption-database";
import { assertEphemeralBillingDatabaseName } from "../test-helpers/ephemeral-database-names";
import { resolveTestSqlProvisionCredentials } from "../test-helpers/test-sql-credentials";

const MIGRATION_193 = "193_billing_financial_persistence.sql";
const integrationDbEnabled = isDatabaseIntegrationEnabled();
const ephemeralBillingDdlAllowed = process.env.INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED === "true";
const ephemeralEnabled = integrationDbEnabled && ephemeralBillingDdlAllowed;
const describeEphemeral = ephemeralEnabled ? describe : describe.skip;

if (process.env.RUN_DB_INTEGRATION_TESTS === "true") {
  if (!integrationDbEnabled) {
    describe("migration 193 DIN-634 integration gate", () => {
      it("refuses silent skip when ephemeral integration session is not configured", () => {
        throw new Error(
          "RUN_DB_INTEGRATION_TESTS=true requires DINAMIC_TEST_SQL_ACTIVE and din_test_<uuid> database env.",
        );
      });
    });
  } else if (!ephemeralBillingDdlAllowed) {
    describe("migration 193 DIN-634 billing DDL gate", () => {
      it("refuses silent skip when INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED is not true", () => {
        throw new Error(
          "INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED=true is required for migration 193 billing proofs.",
        );
      });
    });
  }
}

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const readRollback = (file: string): string =>
  readFileSync(join(migrationsDir, "rollback", file), "utf8");

const assertFinancialTestDatabaseContext = async (pool: sql.ConnectionPool): Promise<string> => {
  assertIntegrationDdlAllowed();
  const databaseName = String(
    (await pool.request().query(`SELECT DB_NAME() AS database_name`)).recordset[0]?.database_name ?? "",
  );
  assertEphemeralBillingDatabaseName(databaseName);
  assert.notEqual(databaseName.toLowerCase(), "dinamic_attendance");
  return databaseName;
};

const apply193RollbackOnDisposableDatabase = async (pool: sql.ConnectionPool): Promise<void> => {
  await assertFinancialTestDatabaseContext(pool);
  await applySqlScriptInTransaction(
    pool,
    readRollback("193_billing_financial_persistence_rollback.sql"),
  );
};

const openSqlPoolOnDatabase = async (databaseName: string): Promise<sql.ConnectionPool> => {
  const credentials = resolveTestSqlProvisionCredentials();
  const pool = new sql.ConnectionPool({
    server: credentials.host,
    port: credentials.port,
    database: databaseName,
    user: credentials.user,
    password: credentials.password,
    options: {
      encrypt: credentials.encrypt,
      trustServerCertificate: credentials.trustServerCertificate,
    },
  });
  await pool.connect();
  return pool;
};

const openBillingEphemeralPool = async (databaseName: string): Promise<sql.ConnectionPool> => {
  assertEphemeralBillingDatabaseName(databaseName);
  return openSqlPoolOnDatabase(databaseName);
};

const tableExists = async (pool: sql.ConnectionPool, name: string): Promise<boolean> => {
  const result = await pool
    .request()
    .input("name", sql.NVarChar(128), name)
    .query(`
      SELECT 1 AS found FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA = N'dbo' AND TABLE_NAME = @name
    `);
  return Boolean(result.recordset[0]);
};

type BillingFixture = {
  companyId: string;
  subscriptionId: string;
  termId: string;
  actorUserId: string;
  otherCompanyId: string;
  otherSubscriptionId: string;
  otherTermId: string;
  otherActorUserId: string;
};

const seedActorUser = async (pool: sql.ConnectionPool, label: string): Promise<string> => {
  const userId = randomUUID();
  const email = `${label}-${randomUUID().slice(0, 8)}@din634.test`;
  await pool
    .request()
    .input("userId", sql.UniqueIdentifier, userId)
    .input("email", sql.NVarChar(255), email)
    .query(`
      INSERT INTO dbo.users (id, name, email, password_hash, role)
      VALUES (@userId, N'DIN634 actor', @email, N'hash', N'COMPANY_ADMIN');
    `);
  return userId;
};

const seedBillingFixture = async (pool: sql.ConnectionPool): Promise<BillingFixture> => {
  const companyId = randomUUID();
  const otherCompanyId = randomUUID();
  await pool
    .request()
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("otherCompanyId", sql.UniqueIdentifier, otherCompanyId)
    .input("nameA", sql.NVarChar(200), `DIN634 A ${randomUUID().slice(0, 8)}`)
    .input("nameB", sql.NVarChar(200), `DIN634 B ${randomUUID().slice(0, 8)}`)
    .query(`
      INSERT INTO dbo.companies (id, name, default_timezone, status)
      VALUES
        (@companyId, @nameA, N'America/Argentina/Buenos_Aires', N'ACTIVE'),
        (@otherCompanyId, @nameB, N'America/Argentina/Buenos_Aires', N'ACTIVE');
    `);

  const actorUserId = await seedActorUser(pool, "a");
  const otherActorUserId = await seedActorUser(pool, "b");

  const planId = randomUUID();
  await pool
    .request()
    .input("planId", sql.UniqueIdentifier, planId)
    .input("code", sql.NVarChar(64), `DIN634-${randomUUID().slice(0, 8)}`)
    .query(`
      INSERT INTO dbo.billing_plans (id, plan_code, display_name, plan_kind, is_active)
      VALUES (@planId, @code, N'DIN634 plan', N'CUSTOM', 1);
    `);

  const subscriptionId = randomUUID();
  const otherSubscriptionId = randomUUID();
  await pool
    .request()
    .input("subId", sql.UniqueIdentifier, subscriptionId)
    .input("companyId", sql.UniqueIdentifier, companyId)
    .input("planId", sql.UniqueIdentifier, planId)
    .input("otherSubId", sql.UniqueIdentifier, otherSubscriptionId)
    .input("otherCompanyId", sql.UniqueIdentifier, otherCompanyId)
    .query(`
      INSERT INTO dbo.billing_subscriptions (
        id, company_id, billing_plan_id, subscription_status, effective_from
      )
      VALUES
        (@subId, @companyId, @planId, N'ACTIVE', '2026-01-01T00:00:00.000Z'),
        (@otherSubId, @otherCompanyId, @planId, N'ACTIVE', '2026-01-01T00:00:00.000Z');
    `);

  const termId = randomUUID();
  const otherTermId = randomUUID();
  await pool
    .request()
    .input("termId", sql.UniqueIdentifier, termId)
    .input("subId", sql.UniqueIdentifier, subscriptionId)
    .input("otherTermId", sql.UniqueIdentifier, otherTermId)
    .input("otherSubId", sql.UniqueIdentifier, otherSubscriptionId)
    .query(`
      INSERT INTO dbo.billing_subscription_terms (
        id, billing_subscription_id, agreed_amount, currency, billing_period,
        price_kind, seat_min, seat_max, effective_from, contract_kind
      )
      VALUES
        (
          @termId, @subId, 1000.000000, N'USD', N'MONTHLY', N'REGULAR', 1, 10,
          '2026-01-01T00:00:00.000Z', N'STANDARD_PAID'
        ),
        (
          @otherTermId, @otherSubId, 500.000000, N'USD', N'MONTHLY', N'REGULAR', 1, 5,
          '2026-01-01T00:00:00.000Z', N'STANDARD_PAID'
        );
    `);

  return {
    companyId,
    subscriptionId,
    termId,
    actorUserId,
    otherCompanyId,
    otherSubscriptionId,
    otherTermId,
    otherActorUserId,
  };
};

const insertObligation = async (
  pool: sql.ConnectionPool,
  input: {
    id: string;
    companyId: string;
    subscriptionId: string;
    termId: string;
    periodStart: string;
    periodEnd: string;
    amount: string;
    currency: string;
    dueAt: string;
    createdByUserId?: string | null;
  },
): Promise<void> => {
  await pool
    .request()
    .input("id", sql.UniqueIdentifier, input.id)
    .input("companyId", sql.UniqueIdentifier, input.companyId)
    .input("subId", sql.UniqueIdentifier, input.subscriptionId)
    .input("termId", sql.UniqueIdentifier, input.termId)
    .input("periodStart", sql.DateTime2, new Date(input.periodStart))
    .input("periodEnd", sql.DateTime2, new Date(input.periodEnd))
    .input("dueAt", sql.DateTime2, new Date(input.dueAt))
    .input("amount", sql.NVarChar(32), input.amount)
    .input("currency", sql.Char(3), input.currency)
    .input("createdByUserId", sql.UniqueIdentifier, input.createdByUserId ?? null)
    .query(`
      INSERT INTO dbo.billing_financial_obligations (
        id, company_id, billing_subscription_id, billing_subscription_term_id,
        contract_period_start, contract_period_end,
        snapshot_agreed_amount, snapshot_currency,
        settlement_agreed_amount, settlement_currency,
        due_at, created_by_user_id
      )
      VALUES (
        @id, @companyId, @subId, @termId,
        @periodStart, @periodEnd, @amount, @currency,
        @amount, @currency,
        @dueAt, @createdByUserId
      );
    `);
};

const insertPayment = async (
  pool: sql.ConnectionPool,
  input: {
    id: string;
    companyId: string;
    obligationId: string;
    amount: string;
    currency: string;
    actorUserId: string | null;
    idempotencyKey: string;
    reversedMovementId?: string | null;
    reversalReason?: string | null;
    movementKind?: "PAYMENT" | "REVERSAL";
  },
): Promise<void> => {
  const movementKind = input.movementKind ?? (input.reversedMovementId ? "REVERSAL" : "PAYMENT");
  await pool
    .request()
    .input("id", sql.UniqueIdentifier, input.id)
    .input("companyId", sql.UniqueIdentifier, input.companyId)
    .input("obligationId", sql.UniqueIdentifier, input.obligationId)
    .input("actorUserId", sql.UniqueIdentifier, input.actorUserId)
    .input("amount", sql.NVarChar(32), input.amount)
    .input("currency", sql.Char(3), input.currency)
    .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey)
    .input("reversedId", sql.UniqueIdentifier, input.reversedMovementId ?? null)
    .input("reason", sql.NVarChar(500), input.reversalReason ?? null)
    .input("movementKind", sql.NVarChar(30), movementKind)
    .query(`
      INSERT INTO dbo.billing_financial_transfer_movements (
        id, company_id, billing_financial_obligation_id, movement_kind,
        amount, currency, effective_at, bank_transfer_reference,
        idempotency_key, reversed_movement_id, reversal_reason, recorded_by_user_id
      )
      VALUES (
        @id, @companyId, @obligationId, @movementKind,
        @amount, @currency, '2026-02-05T12:00:00.000Z', N'TRX-001',
        @idempotencyKey, @reversedId, @reason, @actorUserId
      );
    `);
};

describeEphemeral("migration 193 DIN-634 financial persistence", () => {
  let ephemeral: EphemeralBillingExemptionHandle;

  before(async () => {
    assert.equal(
      ephemeralEnabled,
      true,
      "suite requires RUN_DB_INTEGRATION_TESTS, ephemeral DB, and INTEGRATION_EPHEMERAL_BILLING_DDL_ALLOWED",
    );
    ephemeral = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(ephemeral);
    await assertFinancialTestDatabaseContext(getPool());
  });

  after(async () => {
    await destroyEphemeralBillingExemptionDatabase(ephemeral);
    assert.equal(ephemeral.evidence.destroyed, true);
  });

  it("registers migration 193 in system_migrations", async () => {
    const applied = await getAppliedMigrations(getPool());
    assert.equal(applied.has(MIGRATION_193), true);
  });

  it("rollback script omits legacy USE and validates ephemeral database shape in SQL", () => {
    const rollback = readRollback("193_billing_financial_persistence_rollback.sql");
    assert.doesNotMatch(rollback, /^\s*USE\s+dinamic_attendance\s*;/im);
    assert.doesNotMatch(stripLegacyDatabaseUse(rollback), /USE\s+dinamic_attendance/i);
    assert.match(rollback, /TRY_CONVERT\(UNIQUEIDENTIFIER, SUBSTRING\(@connected_db, 10, 36\)\)/);
    assert.match(rollback, /LEFT\(@connected_db, 11\) = N'din406_bce_'/);
    assert.match(rollback, /193_billing_financial_persistence\.sql/);
    assert.match(rollback, /TABLOCKX,\s*HOLDLOCK/i);
    assert.doesNotMatch(rollback, /SELECT TOP 0 id/i);
    const movementsLock = rollback.indexOf("billing_financial_transfer_movements");
    const obligationsLock = rollback.indexOf("billing_financial_obligations", movementsLock + 1);
    const movementGuard = rollback.indexOf("billing financial transfer movements contain data");
    assert.ok(movementsLock >= 0);
    assert.ok(obligationsLock > movementsLock);
    assert.ok(movementGuard > obligationsLock);
  });

  it("real rollback rejects a controlled disposable database with non-allowed name shape", async () => {
    const forbiddenDatabaseName = `din406_bce_invalid_${randomUUID().replaceAll("-", "")}`;
    const credentials = resolveTestSqlProvisionCredentials();
    let masterPool: sql.ConnectionPool | null = null;
    let forbiddenPool: sql.ConnectionPool | null = null;
    let databaseCreated = false;
    try {
      masterPool = new sql.ConnectionPool({
        server: credentials.host,
        port: credentials.port,
        database: "master",
        user: credentials.user,
        password: credentials.password,
        options: {
          encrypt: credentials.encrypt,
          trustServerCertificate: credentials.trustServerCertificate,
        },
      });
      await masterPool.connect();
      await assertEphemeralBillingExemptionTestsAllowed(masterPool);
      await masterPool.request().query(`CREATE DATABASE [${forbiddenDatabaseName}]`);
      databaseCreated = true;

      forbiddenPool = await openSqlPoolOnDatabase(forbiddenDatabaseName);
      await forbiddenPool.request().query(`
        CREATE TABLE dbo.system_migrations (
          migration_name NVARCHAR(255) NOT NULL PRIMARY KEY,
          applied_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
        );
        INSERT INTO dbo.system_migrations (migration_name)
        VALUES (N'193_billing_financial_persistence.sql');
      `);

      await assert.rejects(
        () =>
          applySqlScriptInTransaction(
            forbiddenPool!,
            readRollback("193_billing_financial_persistence_rollback.sql"),
          ),
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          assert.match(message, /50193|disposable ephemeral test database required/i);
          return true;
        },
      );

      assert.equal(await tableExists(forbiddenPool, "system_migrations"), true);
      const stillRegistered = await forbiddenPool.request().query(`
        SELECT 1 AS found
        FROM dbo.system_migrations
        WHERE migration_name = N'193_billing_financial_persistence.sql'
      `);
      assert.equal(Boolean(stillRegistered.recordset[0]), true);
    } finally {
      await forbiddenPool?.close().catch(() => undefined);
      if (masterPool) {
        try {
          if (databaseCreated) {
            await masterPool.request().query(`
              IF DB_ID(N'${forbiddenDatabaseName}') IS NOT NULL
              BEGIN
                ALTER DATABASE [${forbiddenDatabaseName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
                DROP DATABASE [${forbiddenDatabaseName}];
              END
            `);
          }
        } finally {
          await masterPool.close().catch(() => undefined);
        }
      }
    }
  });

  it("blocks immutability mutations on obligations and movements", async () => {
    const pool = getPool();
    const fx = await seedBillingFixture(pool);
    const obligationId = randomUUID();
    await insertObligation(pool, {
      id: obligationId,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart: "2026-02-01T00:00:00.000Z",
      periodEnd: "2026-03-01T00:00:00.000Z",
      amount: "1000.000000",
      currency: "USD",
      dueAt: "2026-02-10T00:00:00.000Z",
    });

    await assert.rejects(
      () =>
        pool.request().input("id", sql.UniqueIdentifier, obligationId).query(`
          UPDATE dbo.billing_financial_obligations SET due_at = SYSUTCDATETIME() WHERE id = @id;
        `),
      /50193|cannot be modified/i,
    );
    await assert.rejects(
      () =>
        pool.request().input("id", sql.UniqueIdentifier, obligationId).query(`
          DELETE FROM dbo.billing_financial_obligations WHERE id = @id;
        `),
      /50193|cannot be modified/i,
    );

    const paymentId = randomUUID();
    await insertPayment(pool, {
      id: paymentId,
      companyId: fx.companyId,
      obligationId,
      amount: "100.000000",
      currency: "USD",
      actorUserId: fx.actorUserId,
      idempotencyKey: `pay-${randomUUID()}`,
    });

    await assert.rejects(
      () =>
        pool.request().input("id", sql.UniqueIdentifier, paymentId).query(`
          UPDATE dbo.billing_financial_transfer_movements SET notes = N'x' WHERE id = @id;
        `),
      /50193|cannot be modified|reversal/i,
    );
    await assert.rejects(
      () =>
        pool.request().input("id", sql.UniqueIdentifier, paymentId).query(`
          DELETE FROM dbo.billing_financial_transfer_movements WHERE id = @id;
        `),
      /50193|cannot be modified|reversal/i,
    );
  });

  it("enforces currency, actor, amounts, tenant references, and reversal parity", async () => {
    const pool = getPool();
    const fx = await seedBillingFixture(pool);
    const obligationId = randomUUID();
    const otherObligationId = randomUUID();
    await insertObligation(pool, {
      id: obligationId,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart: "2026-03-01T00:00:00.000Z",
      periodEnd: "2026-04-01T00:00:00.000Z",
      amount: "1000.000000",
      currency: "USD",
      dueAt: "2026-03-10T00:00:00.000Z",
    });
    await insertObligation(pool, {
      id: otherObligationId,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart: "2026-04-01T00:00:00.000Z",
      periodEnd: "2026-05-01T00:00:00.000Z",
      amount: "800.000000",
      currency: "USD",
      dueAt: "2026-04-10T00:00:00.000Z",
    });

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "100.000000",
          currency: "ARS",
          actorUserId: fx.actorUserId,
          idempotencyKey: `bad-currency-${randomUUID()}`,
        }),
      /50193|currency|CK_bftm|snapshot/i,
    );

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "0.000000",
          currency: "USD",
          actorUserId: fx.actorUserId,
          idempotencyKey: `zero-${randomUUID()}`,
        }),
      /CK_bftm_amount_positive|amount/i,
    );

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "-5.000000",
          currency: "USD",
          actorUserId: fx.actorUserId,
          idempotencyKey: `neg-${randomUUID()}`,
        }),
      /CK_bftm_amount_positive|amount/i,
    );

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "50.000000",
          currency: "USD",
          actorUserId: null,
          idempotencyKey: `no-actor-${randomUUID()}`,
        }),
      /CK_bftm_manual_actor_required|actor/i,
    );

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "50.000000",
          currency: "USD",
          actorUserId: randomUUID(),
          idempotencyKey: `bad-actor-${randomUUID()}`,
        }),
      /FK_bftm_recorded_by_user|foreign key/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("id", sql.UniqueIdentifier, randomUUID())
          .input("companyId", sql.UniqueIdentifier, fx.otherCompanyId)
          .input("subId", sql.UniqueIdentifier, fx.subscriptionId)
          .input("termId", sql.UniqueIdentifier, fx.termId)
          .input("periodStart", sql.DateTime2, new Date("2026-06-01T00:00:00.000Z"))
          .input("periodEnd", sql.DateTime2, new Date("2026-07-01T00:00:00.000Z"))
          .input("dueAt", sql.DateTime2, new Date("2026-06-10T00:00:00.000Z"))
          .query(`
            INSERT INTO dbo.billing_financial_obligations (
              id, company_id, billing_subscription_id, billing_subscription_term_id,
              contract_period_start, contract_period_end,
              snapshot_agreed_amount, snapshot_currency,
              settlement_agreed_amount, settlement_currency,
              due_at
            )
            VALUES (
              @id, @companyId, @subId, @termId,
              @periodStart, @periodEnd, 1000.000000, N'USD',
              1000.000000, N'USD',
              @dueAt
            );
          `),
      /FK_bfo_subscription_company|FK_bfo_term_subscription|foreign key/i,
    );

    const paymentId = randomUUID();
    await insertPayment(pool, {
      id: paymentId,
      companyId: fx.companyId,
      obligationId,
      amount: "250.000000",
      currency: "USD",
      actorUserId: fx.actorUserId,
      idempotencyKey: `pay-${randomUUID()}`,
    });

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "249.000000",
          currency: "USD",
          actorUserId: fx.actorUserId,
          idempotencyKey: `rev-bad-amt-${randomUUID()}`,
          reversedMovementId: paymentId,
          reversalReason: "Amount mismatch",
          movementKind: "REVERSAL",
        }),
      /50193|exactly match|amount/i,
    );

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId: otherObligationId,
          amount: "250.000000",
          currency: "USD",
          actorUserId: fx.actorUserId,
          idempotencyKey: `rev-wrong-obl-${randomUUID()}`,
          reversedMovementId: paymentId,
          reversalReason: "Wrong obligation",
          movementKind: "REVERSAL",
        }),
      /50193|exactly match|obligation/i,
    );

    const otherTenantObligationId = randomUUID();
    await insertObligation(pool, {
      id: otherTenantObligationId,
      companyId: fx.otherCompanyId,
      subscriptionId: fx.otherSubscriptionId,
      termId: fx.otherTermId,
      periodStart: "2026-06-01T00:00:00.000Z",
      periodEnd: "2026-07-01T00:00:00.000Z",
      amount: "500.000000",
      currency: "USD",
      dueAt: "2026-06-10T00:00:00.000Z",
    });

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.otherCompanyId,
          obligationId: otherTenantObligationId,
          amount: "250.000000",
          currency: "USD",
          actorUserId: fx.otherActorUserId,
          idempotencyKey: `rev-tenant-${randomUUID()}`,
          reversedMovementId: paymentId,
          reversalReason: "Cross tenant",
          movementKind: "REVERSAL",
        }),
      /FK_bftm_reversed_movement_company/i,
    );

    const reversalId = randomUUID();
    await insertPayment(pool, {
      id: reversalId,
      companyId: fx.companyId,
      obligationId,
      amount: "250.000000",
      currency: "USD",
      actorUserId: fx.actorUserId,
      idempotencyKey: `rev-${randomUUID()}`,
      reversedMovementId: paymentId,
      reversalReason: "Bank returned transfer",
      movementKind: "REVERSAL",
    });

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "250.000000",
          currency: "USD",
          actorUserId: fx.actorUserId,
          idempotencyKey: `rev-of-rev-${randomUUID()}`,
          reversedMovementId: reversalId,
          reversalReason: "Second reversal",
          movementKind: "REVERSAL",
        }),
      /50193|original payment|movement_kind|exactly match/i,
    );

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "250.000000",
          currency: "USD",
          actorUserId: fx.actorUserId,
          idempotencyKey: `rev-dup-${randomUUID()}`,
          reversedMovementId: paymentId,
          reversalReason: "Duplicate reversal",
          movementKind: "REVERSAL",
        }),
      /UX_bftm_company_reversed_movement|duplicate key/i,
    );
  });

  it("enforces contractual period uniqueness across term changes and payment idempotency", async () => {
    const pool = getPool();
    const fx = await seedBillingFixture(pool);
    const periodStart = "2026-07-01T00:00:00.000Z";
    const periodEnd = "2026-08-01T00:00:00.000Z";
    const obligationId = randomUUID();
    await insertObligation(pool, {
      id: obligationId,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart,
      periodEnd,
      amount: "1000.000000",
      currency: "USD",
      dueAt: "2026-07-10T00:00:00.000Z",
    });

    await pool
      .request()
      .input("termId", sql.UniqueIdentifier, fx.termId)
      .query(`
        UPDATE dbo.billing_subscription_terms
        SET effective_to = '2026-07-14T23:59:59.999Z'
        WHERE id = @termId;
      `);

    const replacementTermId = randomUUID();
    await pool
      .request()
      .input("termId", sql.UniqueIdentifier, replacementTermId)
      .input("subId", sql.UniqueIdentifier, fx.subscriptionId)
      .query(`
        INSERT INTO dbo.billing_subscription_terms (
          id, billing_subscription_id, agreed_amount, currency, billing_period,
          price_kind, seat_min, seat_max, effective_from, contract_kind
        )
        VALUES (
          @termId, @subId, 1500.000000, N'USD', N'MONTHLY', N'REGULAR', 1, 10,
          '2026-07-15T00:00:00.000Z', N'STANDARD_PAID'
        );
      `);

    await assert.rejects(
      () =>
        insertObligation(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          subscriptionId: fx.subscriptionId,
          termId: replacementTermId,
          periodStart,
          periodEnd,
          amount: "1500.000000",
          currency: "USD",
          dueAt: "2026-07-12T00:00:00.000Z",
        }),
      /UX_bfo_company_subscription_contract_period|duplicate key/i,
    );

    const sharedIdempotencyKey = `din634-idem-${randomUUID()}`;
    await insertPayment(pool, {
      id: randomUUID(),
      companyId: fx.companyId,
      obligationId,
      amount: "100.000000",
      currency: "USD",
      actorUserId: fx.actorUserId,
      idempotencyKey: sharedIdempotencyKey,
    });

    await assert.rejects(
      () =>
        insertPayment(pool, {
          id: randomUUID(),
          companyId: fx.companyId,
          obligationId,
          amount: "100.000000",
          currency: "USD",
          actorUserId: fx.actorUserId,
          idempotencyKey: sharedIdempotencyKey,
        }),
      /UQ_bftm_company_idempotency|duplicate key/i,
    );
  });

  it("rejects multi-row mutations and keeps existing financial rows intact", async () => {
    const pool = getPool();
    const fx = await seedBillingFixture(pool);
    const obligationA = randomUUID();
    const obligationB = randomUUID();
    await insertObligation(pool, {
      id: obligationA,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart: "2026-08-01T00:00:00.000Z",
      periodEnd: "2026-09-01T00:00:00.000Z",
      amount: "700.000000",
      currency: "USD",
      dueAt: "2026-08-10T00:00:00.000Z",
    });
    await insertObligation(pool, {
      id: obligationB,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart: "2026-09-01T00:00:00.000Z",
      periodEnd: "2026-10-01T00:00:00.000Z",
      amount: "800.000000",
      currency: "USD",
      dueAt: "2026-09-10T00:00:00.000Z",
    });

  const paymentA = randomUUID();
  const paymentB = randomUUID();
  await insertPayment(pool, {
    id: paymentA,
    companyId: fx.companyId,
    obligationId: obligationA,
    amount: "50.000000",
    currency: "USD",
    actorUserId: fx.actorUserId,
    idempotencyKey: `pay-a-${randomUUID()}`,
  });
  await insertPayment(pool, {
    id: paymentB,
    companyId: fx.companyId,
    obligationId: obligationB,
    amount: "60.000000",
    currency: "USD",
    actorUserId: fx.actorUserId,
    idempotencyKey: `pay-b-${randomUUID()}`,
  });

    const beforeObligations = Number(
      (
        await pool
          .request()
          .input("companyId", sql.UniqueIdentifier, fx.companyId)
          .query(`SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WHERE company_id = @companyId`)
      ).recordset[0]?.c,
    );
    const beforeMovements = Number(
      (
        await pool
          .request()
          .input("companyId", sql.UniqueIdentifier, fx.companyId)
          .query(`
            SELECT COUNT(*) AS c FROM dbo.billing_financial_transfer_movements WHERE company_id = @companyId
          `)
      ).recordset[0]?.c,
    );
    assert.equal(beforeObligations, 2);
    assert.equal(beforeMovements, 2);

    await assert.rejects(
      () =>
        pool.request().input("companyId", sql.UniqueIdentifier, fx.companyId).query(`
          UPDATE dbo.billing_financial_obligations
          SET due_at = due_at
          WHERE company_id = @companyId;
        `),
      /50193|cannot be modified/i,
    );
    await assert.rejects(
      () =>
        pool.request().input("companyId", sql.UniqueIdentifier, fx.companyId).query(`
          DELETE FROM dbo.billing_financial_transfer_movements
          WHERE company_id = @companyId;
        `),
      /50193|cannot be modified|reversal/i,
    );

    const afterObligations = Number(
      (
        await pool
          .request()
          .input("companyId", sql.UniqueIdentifier, fx.companyId)
          .query(`SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WHERE company_id = @companyId`)
      ).recordset[0]?.c,
    );
    const afterMovements = Number(
      (
        await pool
          .request()
          .input("companyId", sql.UniqueIdentifier, fx.companyId)
          .query(`
            SELECT COUNT(*) AS c FROM dbo.billing_financial_transfer_movements WHERE company_id = @companyId
          `)
      ).recordset[0]?.c,
    );
    assert.equal(afterObligations, beforeObligations);
    assert.equal(afterMovements, beforeMovements);
  });

  it("rollback-style exclusive locks block concurrent movement inserts until released", async () => {
    const pool = getPool();
    const databaseName = await assertFinancialTestDatabaseContext(pool);
    const fx = await seedBillingFixture(pool);
    const obligationId = randomUUID();
    await insertObligation(pool, {
      id: obligationId,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart: "2026-10-01T00:00:00.000Z",
      periodEnd: "2026-11-01T00:00:00.000Z",
      amount: "900.000000",
      currency: "USD",
      dueAt: "2026-10-10T00:00:00.000Z",
    });

    let locker: sql.ConnectionPool | null = null;
    let contender: sql.ConnectionPool | null = null;
    let lockTx: sql.Transaction | null = null;
    let contenderTx: sql.Transaction | null = null;
    try {
      locker = await openBillingEphemeralPool(databaseName);
      contender = await openBillingEphemeralPool(databaseName);

      lockTx = new sql.Transaction(locker);
      await lockTx.begin();
      await new sql.Request(lockTx).query(`SET XACT_ABORT ON;`);
      await new sql.Request(lockTx).query(`
        SELECT COUNT(*) AS c FROM dbo.billing_financial_transfer_movements WITH (TABLOCKX, HOLDLOCK);
        SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations WITH (TABLOCKX, HOLDLOCK);
      `);

      contenderTx = new sql.Transaction(contender);
      await contenderTx.begin();

      let contenderError: unknown = null;
      try {
        const contenderInsert = new sql.Request(contenderTx);
        (contenderInsert as sql.Request & { timeout: number }).timeout = 5000;
        await contenderInsert
          .input("id", sql.UniqueIdentifier, randomUUID())
          .input("companyId", sql.UniqueIdentifier, fx.companyId)
          .input("obligationId", sql.UniqueIdentifier, obligationId)
          .input("actorUserId", sql.UniqueIdentifier, fx.actorUserId)
          .input("idempotencyKey", sql.NVarChar(128), `lock-contend-${randomUUID()}`)
          .query(`
            SET XACT_ABORT ON;
            SET LOCK_TIMEOUT 1000;
            INSERT INTO dbo.billing_financial_transfer_movements (
              id, company_id, billing_financial_obligation_id, movement_kind,
              amount, currency, effective_at, idempotency_key, recorded_by_user_id
            )
            VALUES (
              @id, @companyId, @obligationId, N'PAYMENT',
              25.000000, N'USD', '2026-10-05T12:00:00.000Z', @idempotencyKey, @actorUserId
            );
          `);
      } catch (error) {
        contenderError = error;
      }

      const sqlLockTimeoutNumber = (error: unknown): number | undefined => {
        const visited = new Set<unknown>();
        const walk = (current: unknown): number | undefined => {
          if (current == null || typeof current !== "object" || visited.has(current)) {
            return undefined;
          }
          visited.add(current);
          const maybe = current as {
            number?: number;
            message?: string;
            originalError?: unknown;
            precedingErrors?: unknown[];
          };
          if (maybe.number === 1222) {
            return 1222;
          }
          const message = String(maybe.message ?? "");
          if (/\b1222\b/.test(message) || /lock request time out period exceeded/i.test(message)) {
            return 1222;
          }
          const nested = [
            maybe.originalError,
            ...(Array.isArray(maybe.precedingErrors) ? maybe.precedingErrors : []),
          ];
          for (const child of nested) {
            const resolved = walk(child);
            if (resolved === 1222) {
              return 1222;
            }
          }
          return undefined;
        };
        return walk(error);
      };

      assert.notEqual(
        contenderError,
        null,
        "expected concurrent insert to fail while exclusive locks are held",
      );
      assert.equal(
        sqlLockTimeoutNumber(contenderError),
        1222,
        `expected SQL Server lock timeout error 1222, received: ${
          contenderError instanceof Error ? contenderError.message : String(contenderError)
        }`,
      );

      try {
        await contenderTx.rollback();
      } catch {
        // transaction may already be aborted
      }
      contenderTx = null;

      await lockTx.rollback();
      lockTx = null;

      await insertPayment(pool, {
        id: randomUUID(),
        companyId: fx.companyId,
        obligationId,
        amount: "25.000000",
        currency: "USD",
        actorUserId: fx.actorUserId,
        idempotencyKey: `lock-after-${randomUUID()}`,
      });
    } finally {
      if (contenderTx) {
        try {
          await contenderTx.rollback();
        } catch {
          // transaction may already be aborted
        }
      }
      if (lockTx) {
        try {
          await lockTx.rollback();
        } catch {
          // transaction may already be aborted
        }
      }
      await locker?.close().catch(() => undefined);
      await contender?.close().catch(() => undefined);
    }
  });

  it("preserves obligation snapshots when the commercial term price changes", async () => {
    const pool = getPool();
    const fx = await seedBillingFixture(pool);
    const obligationId = randomUUID();
    const periodStart = "2026-05-01T00:00:00.000Z";
    const periodEnd = "2026-06-01T00:00:00.000Z";
    await insertObligation(pool, {
      id: obligationId,
      companyId: fx.companyId,
      subscriptionId: fx.subscriptionId,
      termId: fx.termId,
      periodStart,
      periodEnd,
      amount: "1000.000000",
      currency: "USD",
      dueAt: "2026-05-10T00:00:00.000Z",
    });

    await pool
      .request()
      .input("termId", sql.UniqueIdentifier, fx.termId)
      .query(`
        UPDATE dbo.billing_subscription_terms
        SET effective_to = '2026-05-14T23:59:59.999Z'
        WHERE id = @termId;
      `);

    const newTermId = randomUUID();
    await pool
      .request()
      .input("termId", sql.UniqueIdentifier, newTermId)
      .input("subId", sql.UniqueIdentifier, fx.subscriptionId)
      .query(`
        INSERT INTO dbo.billing_subscription_terms (
          id, billing_subscription_id, agreed_amount, currency, billing_period,
          price_kind, seat_min, seat_max, effective_from, contract_kind
        )
        VALUES (
          @termId, @subId, 1500.000000, N'USD', N'MONTHLY', N'REGULAR', 1, 10,
          '2026-05-15T00:00:00.000Z', N'STANDARD_PAID'
        );
      `);

    const snapshot = await pool.request().input("id", sql.UniqueIdentifier, obligationId).query(`
      SELECT snapshot_agreed_amount, snapshot_currency, billing_subscription_term_id
      FROM dbo.billing_financial_obligations
      WHERE id = @id
    `);
    assert.equal(String(snapshot.recordset[0]?.snapshot_agreed_amount), "1000");
    assert.equal(snapshot.recordset[0]?.snapshot_currency, "USD");
    assert.equal(
      String(snapshot.recordset[0]?.billing_subscription_term_id).toLowerCase(),
      fx.termId.toLowerCase(),
    );
  });

  it("rejects rollback with financial data and leaves schema unchanged", async () => {
    const pool = getPool();
    const obligationsBefore = await pool.request().query(`
      SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations
    `);
    const movementsBefore = await pool.request().query(`
      SELECT COUNT(*) AS c FROM dbo.billing_financial_transfer_movements
    `);
    assert.ok(Number(obligationsBefore.recordset[0]?.c) > 0);
    assert.ok(Number(movementsBefore.recordset[0]?.c) > 0);

    await assert.rejects(
      () => apply193RollbackOnDisposableDatabase(pool),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /50193|Rollback blocked|financial/i);
        return true;
      },
    );

    assert.equal(await tableExists(pool, "billing_financial_obligations"), true);
    assert.equal(await tableExists(pool, "billing_financial_transfer_movements"), true);
    const obligationsAfter = await pool.request().query(`
      SELECT COUNT(*) AS c FROM dbo.billing_financial_obligations
    `);
    const movementsAfter = await pool.request().query(`
      SELECT COUNT(*) AS c FROM dbo.billing_financial_transfer_movements
    `);
    assert.equal(obligationsAfter.recordset[0]?.c, obligationsBefore.recordset[0]?.c);
    assert.equal(movementsAfter.recordset[0]?.c, movementsBefore.recordset[0]?.c);
    const applied = await getAppliedMigrations(pool);
    assert.equal(applied.has(MIGRATION_193), true);
  });
});

describeEphemeral("migration 193 DIN-634 rollback empty disposable database", () => {
  let ephemeral: EphemeralBillingExemptionHandle;

  before(async () => {
    assert.equal(ephemeralEnabled, true);
    ephemeral = await createEphemeralBillingExemptionDatabase();
    await activateEphemeralBillingExemptionDatabase(ephemeral);
    await assertFinancialTestDatabaseContext(getPool());
  });

  after(async () => {
    await destroyEphemeralBillingExemptionDatabase(ephemeral);
    assert.equal(ephemeral.evidence.destroyed, true);
  });

  it("applies empty rollback, drops schema, and clears system_migrations", async () => {
    const pool = getPool();
    assert.equal(await tableExists(pool, "billing_financial_obligations"), true);
    assert.equal((await getAppliedMigrations(pool)).has(MIGRATION_193), true);

    const applied = await getAppliedMigrations(pool);
    if (applied.has("196_billing_financial_suspensions.sql")) {
      await applySqlScriptInTransaction(
        pool,
        readRollback("196_billing_financial_suspensions_rollback.sql"),
      );
    }
    if (applied.has("195_billing_financial_notification_deliveries.sql")) {
      await applySqlScriptInTransaction(
        pool,
        readRollback("195_billing_financial_notification_deliveries_rollback.sql"),
      );
    }

    await apply193RollbackOnDisposableDatabase(pool);

    assert.equal(await tableExists(pool, "billing_financial_obligations"), false);
    assert.equal(await tableExists(pool, "billing_financial_transfer_movements"), false);
    assert.equal((await getAppliedMigrations(pool)).has(MIGRATION_193), false);
  });
});