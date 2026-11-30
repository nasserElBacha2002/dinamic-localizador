import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { generateEphemeralIntegrationDatabaseName } from "./ephemeral-database-names";
import {
  assertHistoricalCleanupTargetRefused,
  assertTestRuntimeDatabaseAllowed,
  integrationSkipRefusalReason,
} from "./test-database-guard";

const KEYS = [
  "NODE_ENV",
  "DB_NAME",
  "DINAMIC_INTEGRATION_DATABASE_NAME",
  "DINAMIC_TEST_SQL_ACTIVE",
  "RUN_DB_INTEGRATION_TESTS",
  "TEST_DB_HOST",
  "TEST_DB_PORT",
  "TEST_DB_USER",
  "TEST_DB_PASSWORD",
] as const;

const backup = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

const restore = (): void => {
  for (const key of KEYS) {
    if (backup[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = backup[key];
    }
  }
};

describe("test database guard (DIN-577)", () => {
  afterEach(() => {
    restore();
  });

  it("rejects DB_NAME=dinamic_attendance while a test process is active", () => {
    process.env.NODE_ENV = "test";
    process.env.DB_NAME = "dinamic_attendance";
    assert.throws(
      () => assertTestRuntimeDatabaseAllowed(process.env.DB_NAME ?? ""),
      /dinamic_attendance/,
    );
  });

  it("rejects master and the unit-test placeholder, and allows ephemeral names", () => {
    process.env.NODE_ENV = "test";
    assert.throws(() => assertTestRuntimeDatabaseAllowed("master"), /master/);
    assert.throws(
      () => assertTestRuntimeDatabaseAllowed("__unit_test_no_database__"),
      /not an allowed ephemeral/,
    );
    assert.doesNotThrow(() =>
      assertTestRuntimeDatabaseAllowed(generateEphemeralIntegrationDatabaseName()),
    );
    assert.doesNotThrow(() => assertTestRuntimeDatabaseAllowed("din406_bce_1730000000000"));
  });

  it("does not skip when integration is requested against dinamic_attendance", () => {
    process.env.RUN_DB_INTEGRATION_TESTS = "true";
    process.env.DINAMIC_TEST_SQL_ACTIVE = "true";
    process.env.TEST_DB_HOST = "localhost";
    process.env.TEST_DB_PORT = "1436";
    process.env.TEST_DB_USER = "sa";
    process.env.TEST_DB_PASSWORD = "test-password";
    process.env.DB_NAME = "dinamic_attendance";
    process.env.DINAMIC_INTEGRATION_DATABASE_NAME = "dinamic_attendance";
    const reason = integrationSkipRefusalReason();
    assert.ok(reason);
    assert.match(reason, /dinamic_attendance/);
    assert.match(reason, /not skipped/);
  });

  it("does not skip when integration is requested without TEST_DB_*", () => {
    process.env.RUN_DB_INTEGRATION_TESTS = "true";
    delete process.env.TEST_DB_HOST;
    delete process.env.TEST_DB_PORT;
    delete process.env.TEST_DB_USER;
    delete process.env.TEST_DB_PASSWORD;
    const reason = integrationSkipRefusalReason();
    assert.ok(reason);
    assert.match(reason, /TEST_DB_HOST/);
    assert.match(reason, /not skipped/);
  });

  it("refuses historical cleanup against ephemeral and system databases", () => {
    assert.throws(
      () => assertHistoricalCleanupTargetRefused(generateEphemeralIntegrationDatabaseName()),
      /ephemeral/,
    );
    assert.throws(() => assertHistoricalCleanupTargetRefused("din406_bce_42"), /ephemeral/);
    assert.throws(() => assertHistoricalCleanupTargetRefused("master"), /system database/);
    assert.doesNotThrow(() => assertHistoricalCleanupTargetRefused("dinamic_attendance"));
  });
});
