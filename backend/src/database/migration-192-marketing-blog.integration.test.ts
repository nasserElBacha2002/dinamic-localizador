/**
 * DIN-590 Fase 3 R2 — migration 192 idempotency identity scope.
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
import { marketingBlogArticleRepository } from "../repositories/marketing/marketing-blog-article.repository";
import { generateMarketingBlogIntegrationApiKey } from "../utils/marketing/marketing-blog-credential-crypto";

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const read192Forward = (): string =>
  readFileSync(join(migrationsDir, "192_marketing_blog_idempotency_identity.sql"), "utf8");

const read192Rollback = (): string =>
  readFileSync(
    join(migrationsDir, "rollback/192_marketing_blog_idempotency_identity_rollback.sql"),
    "utf8",
  );

describeDatabaseIntegration("migration 192 marketing blog idempotency identity", () => {
  before(async () => {
    await setupDatabaseIntegration();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("forward migration is idempotent", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read192Forward()));
    const column = await pool.request().query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = N'dbo'
        AND TABLE_NAME = N'marketing_blog_idempotency_keys'
        AND COLUMN_NAME = N'actor_integration_identity_id'
    `);
    assert.equal(Boolean(column.recordset[0]), true);
  });

  it("F72 — rollback blocked when identity-scoped idempotency rows exist", async () => {
    const pool = getPool();
    const platformAdmin = await userRepository.findByEmail(resolveIntegrationPlatformAdminEmail());
    assert.ok(platformAdmin?.id);
    const generated = generateMarketingBlogIntegrationApiKey();
    const credential = await marketingBlogIntegrationCredentialRepository.insert({
      name: `rb192-${randomUUID().slice(0, 6)}`,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      createdByUserId: platformAdmin.id,
    });
    const article = await marketingBlogArticleRepository.insert({
      slug: `rb192-${randomUUID().slice(0, 8)}`,
      createdByCredentialId: credential.id,
      createdByIntegrationIdentityId: credential.integrationIdentityId,
    });
    const articleId = article.id;
    const credentialId = credential.id;
    const identityId = credential.integrationIdentityId;
    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("credentialId", sql.UniqueIdentifier, credentialId)
      .input("identityId", sql.UniqueIdentifier, identityId)
      .query(`
        INSERT INTO dbo.marketing_blog_idempotency_keys (
          scope,
          idempotency_key,
          article_id,
          actor_credential_id,
          actor_integration_identity_id,
          request_digest
        )
        VALUES (
          N'draft_create',
          N'blocked-rollback',
          @articleId,
          @credentialId,
          @identityId,
          REPLICATE(N'0', 64)
        )
      `);
    await assert.rejects(
      () => applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read192Rollback())),
    );
    await pool.request().query(`
      DELETE FROM dbo.marketing_blog_idempotency_keys WHERE idempotency_key = N'blocked-rollback'
    `);
  });

  it("F56 — rollback then forward restores identity idempotency index", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read192Rollback()));
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read192Forward()));
    const index = await pool.request().query(`
      SELECT 1 AS found
      FROM sys.indexes
      WHERE name = N'UQ_marketing_blog_idempotency_keys_scope_key_identity'
        AND object_id = OBJECT_ID(N'dbo.marketing_blog_idempotency_keys')
    `);
    assert.equal(Boolean(index.recordset[0]), true);
  });
});