/**
 * DIN-590 Fase 3 corrections — migration 191 integration identity + idempotency columns.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "./connection";
import { applySqlScriptInTransaction, stripLegacyDatabaseUse } from "./run-migrations";
import { resolveIntegrationPlatformAdminEmail } from "../test-helpers/integration-platform-admin";
import { userRepository } from "../repositories/identity/user.repository";
import { marketingBlogIntegrationCredentialRepository } from "../repositories/marketing/marketing-blog-integration-credential.repository";
import { generateMarketingBlogIntegrationApiKey } from "../utils/marketing/marketing-blog-credential-crypto";

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const read191Forward = (): string =>
  readFileSync(join(migrationsDir, "191_marketing_blog_phase3_corrections.sql"), "utf8");

const read191Rollback = (): string =>
  readFileSync(
    join(migrationsDir, "rollback/191_marketing_blog_phase3_corrections_rollback.sql"),
    "utf8",
  );

describeDatabaseIntegration("migration 191 marketing blog phase 3 corrections", () => {
  before(async () => {
    await setupDatabaseIntegration();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("F72 — rollback is rejected when integration identity data exists", async () => {
    const pool = getPool();
    const platformAdmin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(platformAdmin?.id);
    const generated = generateMarketingBlogIntegrationApiKey();
    const credential = await marketingBlogIntegrationCredentialRepository.insert({
      name: `rb191-${randomUUID().slice(0, 6)}`,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: platformAdmin.id,
    });
    const credentialId = credential.id;
    const identityId = credential.integrationIdentityId;
    const slug = `rb191-${Date.now()}`;
    await pool
      .request()
      .input("slug", sql.NVarChar(120), slug)
      .input("credentialId", sql.UniqueIdentifier, credentialId)
      .input("identityId", sql.UniqueIdentifier, identityId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (
          slug, created_by_credential_id, created_by_integration_identity_id
        )
        VALUES (@slug, @credentialId, @identityId)
      `);
    await assert.rejects(
      () => applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read191Rollback())),
    );
    await pool.request().input("slug", sql.NVarChar(120), slug).query(`
      DELETE FROM dbo.marketing_blog_articles WHERE slug = @slug
    `);
  });

  it("forward migration is idempotent and adds identity columns", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read191Forward()));
    const column = await pool.request().query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = N'dbo'
        AND TABLE_NAME = N'marketing_blog_integration_credentials'
        AND COLUMN_NAME = N'integration_identity_id'
    `);
    assert.equal(Boolean(column.recordset[0]), true);
  });
});