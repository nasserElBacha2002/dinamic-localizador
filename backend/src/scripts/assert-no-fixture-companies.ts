/**
 * DIN-577 — post-run check. Fails if the ephemeral integration database
 * still has companies whose names match the fixture sweep.
 *
 * Invoked by backend/scripts/run-integration-tests.mjs before DROP DATABASE.
 */
import { closeDatabase, connectDatabase } from "../database/connection";
import { assertNoFixtureCompaniesRemain } from "../test-helpers/integration-cleanup";
import { isAllowedEphemeralTestDatabaseName, configuredIntegrationDatabaseName } from "../test-helpers/test-database-guard";

const main = async (): Promise<void> => {
  const databaseName = configuredIntegrationDatabaseName();
  if (!isAllowedEphemeralTestDatabaseName(databaseName)) {
    throw new Error(
      `Refusing fixture leftover check: database "${databaseName || "(empty)"}" is not an ephemeral test database.`,
    );
  }
  if (process.env.RUN_DB_INTEGRATION_TESTS !== "true" || process.env.DINAMIC_TEST_SQL_ACTIVE !== "true") {
    throw new Error(
      "Refusing fixture leftover check outside an ephemeral integration session.",
    );
  }

  await connectDatabase();
  try {
    await assertNoFixtureCompaniesRemain();
    console.log(
      `[assert-no-fixture-companies] no fixture company rows remain in ${databaseName}`,
    );
  } finally {
    await closeDatabase();
  }
};

void main().catch((error: unknown) => {
  console.error("[assert-no-fixture-companies] failed:", error);
  process.exit(1);
});
