import {
  isAnyEphemeralTestDatabaseName,
  isEphemeralBillingDatabaseName,
  isEphemeralIntegrationDatabaseName,
} from "./ephemeral-database-names";
import { isProtectedPersistentDatabaseName } from "./test-sql-server-guard";

const REQUIRED_TEST_DB_KEYS = [
  "TEST_DB_HOST",
  "TEST_DB_PORT",
  "TEST_DB_USER",
  "TEST_DB_PASSWORD",
] as const;

/** node:test sets NODE_TEST_CONTEXT. `--test` covers a runner started without that env. */
export const isNodeTestRunnerActive = (): boolean => {
  if (process.env.NODE_TEST_CONTEXT?.trim()) {
    return true;
  }
  return [...process.execArgv, ...process.argv].some(
    (arg) => arg === "--test" || arg.startsWith("--test-"),
  );
};

export const isTestDatabaseGuardActive = (): boolean =>
  process.env.NODE_ENV === "test" || isNodeTestRunnerActive();

export const configuredIntegrationDatabaseName = (): string =>
  process.env.DINAMIC_INTEGRATION_DATABASE_NAME?.trim() || process.env.DB_NAME?.trim() || "";

export const isAllowedEphemeralTestDatabaseName = (databaseName: string): boolean =>
  isEphemeralIntegrationDatabaseName(databaseName) || isEphemeralBillingDatabaseName(databaseName);

/**
 * Fail closed whenever a test process is about to open SQL.
 * Allowed names are `din_test_<uuid>` and `din406_bce_<digits>` only.
 * `dinamic_attendance`, `master`, and the other protected names are rejected.
 */
export const assertTestRuntimeDatabaseAllowed = (databaseName: string): void => {
  if (!isTestDatabaseGuardActive()) {
    return;
  }
  const name = databaseName.trim();
  if (!name) {
    throw new Error(
      "Refusing test SQL connection: database name is empty. Integration tests must use an ephemeral din_test_<uuid> database.",
    );
  }
  if (isProtectedPersistentDatabaseName(name) || !isAnyEphemeralTestDatabaseName(name)) {
    throw new Error(
      `Refusing test SQL connection: database "${name}" is not an allowed ephemeral test database (din_test_<uuid> or din406_bce_<digits>). Protected names include dinamic_attendance, master, msdb, tempdb and model.`,
    );
  }
};

export const missingTestDbEnvKeys = (): string[] =>
  REQUIRED_TEST_DB_KEYS.filter((key) => !process.env[key]?.trim());

/**
 * When integration was requested, missing TEST_DB_* or a non-ephemeral DB_NAME
 * is an error. Callers must not turn that into describe.skip.
 */
export const assertIntegrationRequestedDatabaseConfigured = (): void => {
  if (process.env.RUN_DB_INTEGRATION_TESTS !== "true") {
    return;
  }
  const missing = missingTestDbEnvKeys();
  if (missing.length > 0) {
    throw new Error(
      `Refusing integration tests: missing ${missing.join(", ")}. Copy backend/.env.test.example and point TEST_DB_* at the disposable sqlserver-test instance. Suites are not skipped.`,
    );
  }
  const databaseName = configuredIntegrationDatabaseName();
  if (!isAllowedEphemeralTestDatabaseName(databaseName)) {
    throw new Error(
      `Refusing integration tests: database "${databaseName || "(empty)"}" is not an ephemeral din_test_<uuid> or din406_bce_<digits> database. dinamic_attendance is not a test target. Suites are not skipped.`,
    );
  }
};

/**
 * null when skipping is correct (integration was not requested) or the
 * ephemeral session is fully configured. A string means integration was
 * requested and the suite must fail instead of skipping.
 */
export const integrationSkipRefusalReason = (): string | null => {
  if (process.env.RUN_DB_INTEGRATION_TESTS !== "true") {
    return null;
  }
  const missing = missingTestDbEnvKeys();
  if (missing.length > 0) {
    return `Integration was requested (RUN_DB_INTEGRATION_TESTS=true) but ${missing.join(", ")} is missing. Suites are not skipped.`;
  }
  if (process.env.DINAMIC_TEST_SQL_ACTIVE !== "true") {
    return "Integration was requested but DINAMIC_TEST_SQL_ACTIVE is not true (ephemeral session was not provisioned). Suites are not skipped.";
  }
  const databaseName = configuredIntegrationDatabaseName();
  if (!isAllowedEphemeralTestDatabaseName(databaseName)) {
    return `Integration was requested against database "${databaseName || "(empty)"}", which is not an allowed ephemeral test database. Suites are not skipped.`;
  }
  return null;
};

/** Historical cleanup and audits must never open an ephemeral test database. */
export const assertHistoricalCleanupTargetRefused = (databaseName: string): void => {
  const name = databaseName.trim();
  if (!name) {
    throw new Error("Refusing historical cleanup: database name is empty.");
  }
  if (isAnyEphemeralTestDatabaseName(name)) {
    throw new Error(
      `Refusing historical cleanup: "${name}" is an ephemeral test database. This script reads backend/.env and only runs against the explicit dev database.`,
    );
  }
  const normalized = name.toLowerCase();
  if (["master", "msdb", "tempdb", "model"].includes(normalized)) {
    throw new Error(`Refusing historical cleanup against system database "${name}".`);
  }
};
