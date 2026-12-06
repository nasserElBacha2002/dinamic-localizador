/**
 * DIN-590 Fase 2A — migration 188 marketing blog persistence constraints.
 * Enable: RUN_DB_INTEGRATION_TESTS=true (ephemeral database).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import sql from "mssql";
import { getPool } from "./connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import {
  applySqlScriptInTransaction,
  runMigrationsOnPool,
  stripLegacyDatabaseUse,
} from "./run-migrations";
import {
  bootstrapEphemeralIntegrationDatabase,
  createEphemeralIntegrationDatabase,
  destroyEphemeralIntegrationDatabase,
} from "../test-helpers/ephemeral-integration-database";
import { seedIntegrationFixturesOnPool } from "../test-helpers/integration-database-seed";
import { resolveTestSqlProvisionCredentials } from "../test-helpers/test-sql-credentials";
import {
  computeBlogApprovableContentSha256,
  type BlogApprovableContent,
} from "../utils/marketing/blog-approvable-content-sha256";

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const read188Forward = (): string =>
  readFileSync(join(migrationsDir, "188_marketing_blog_persistence.sql"), "utf8");

const readRollbackScript = (fileName: string): string =>
  readFileSync(join(migrationsDir, "rollback", fileName), "utf8");

const read188Rollback = (): string => readRollbackScript("188_marketing_blog_persistence_rollback.sql");

const MARKETING_BLOG_ROLLBACK_SCRIPTS = [
  "192_marketing_blog_idempotency_identity_rollback.sql",
  "191_marketing_blog_phase3_corrections_rollback.sql",
  "190_marketing_blog_credentials_auth_rollback.sql",
  "189_marketing_blog_published_content_at_rollback.sql",
  "188_marketing_blog_persistence_rollback.sql",
] as const;

const MARKETING_BLOG_FORWARD_MIGRATIONS = [
  "188_marketing_blog_persistence.sql",
  "189_marketing_blog_published_content_at.sql",
  "190_marketing_blog_credentials_auth.sql",
  "191_marketing_blog_phase3_corrections.sql",
  "192_marketing_blog_idempotency_identity.sql",
] as const;

const applyMarketingBlogRollbackStack = async (pool: sql.ConnectionPool): Promise<void> => {
  for (const scriptName of MARKETING_BLOG_ROLLBACK_SCRIPTS) {
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(readRollbackScript(scriptName)));
  }
};

const clearMarketingBlogMigrationRegistry = async (pool: sql.ConnectionPool): Promise<void> => {
  for (const migrationName of MARKETING_BLOG_FORWARD_MIGRATIONS) {
    await pool
      .request()
      .input("migrationName", sql.NVarChar(255), migrationName)
      .query(`DELETE FROM dbo.system_migrations WHERE migration_name = @migrationName`);
  }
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

const baseContent = (overrides?: Partial<BlogApprovableContent>): BlogApprovableContent => ({
  title: "Título",
  summary: null,
  bodyMarkdown: "cuerpo",
  heroImageObjectKey: null,
  heroImageAlt: null,
  metaTitle: null,
  metaDescription: null,
  ...overrides,
});

const sha = (content: BlogApprovableContent) => computeBlogApprovableContentSha256(content);

const resolveAnyActiveUserId = async (pool: sql.ConnectionPool): Promise<string> => {
  const result = await pool.request().query(`
    SELECT TOP 1 id FROM dbo.users WHERE active = 1
  `);
  const id = result.recordset[0]?.id as string | undefined;
  assert.ok(id, "ephemeral database must include at least one active user");
  return id;
};

describeDatabaseIntegration("migration 188 marketing blog persistence", () => {
  before(async () => {
    await setupDatabaseIntegration();
    const pool = getPool();
    assert.equal(await tableExists(pool, "marketing_blog_articles"), true);
    assert.equal(await tableExists(pool, "marketing_blog_article_revisions"), true);
    assert.equal(await tableExists(pool, "marketing_blog_action_logs"), true);
    assert.equal(await tableExists(pool, "marketing_blog_integration_credentials"), true);
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("registers migration 188 in system_migrations", async () => {
    const result = await getPool().request().query(`
      SELECT 1 AS found
      FROM dbo.system_migrations
      WHERE migration_name = N'188_marketing_blog_persistence.sql'
    `);
    assert.equal(Boolean(result.recordset[0]), true);
  });

  it("F01 — PUBLISHED exige revisión APPROVED del mismo artículo", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const pendingRevisionId = randomUUID();
    const slug = `f01-${randomUUID().slice(0, 8)}`;
    const content = baseContent();
    const digest = sha(content);

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), slug)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId)
      `);

    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, pendingRevisionId)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("digest", sql.Char(64), digest)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown,
          content_sha256, author_user_id
        )
        VALUES (
          @revisionId, @articleId, 1, N'PENDING_REVIEW', N'Título', N'cuerpo', @digest, @userId
        )
      `);

    await assert.rejects(
      () =>
        pool
          .request()
          .input("articleId", sql.UniqueIdentifier, articleId)
          .input("pendingRevisionId", sql.UniqueIdentifier, pendingRevisionId)
          .query(`
            UPDATE dbo.marketing_blog_articles
            SET
              publication_status = N'PUBLISHED',
              published_revision_id = @pendingRevisionId,
              published_at = SYSUTCDATETIME()
            WHERE id = @articleId
          `),
      /50188|APPROVED/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("articleId", sql.UniqueIdentifier, articleId)
          .query(`
            UPDATE dbo.marketing_blog_articles
            SET publication_status = N'PUBLISHED', published_at = SYSUTCDATETIME()
            WHERE id = @articleId
          `),
      /50188|PUBLISHED articles must reference/i,
    );
  });

  it("F02 — slug_locked no se puede revertir tras publicar", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const revisionId = randomUUID();
    const slug = `f02-${randomUUID().slice(0, 8)}`;
    const digest = sha(baseContent());

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), slug)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId)
      `);

    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("digest", sql.Char(64), digest)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown,
          content_sha256, author_user_id, approved_by_user_id, approved_at
        )
        VALUES (
          @revisionId, @articleId, 1, N'APPROVED', N'Título', N'cuerpo', @digest,
          @userId, @userId, SYSUTCDATETIME()
        )
      `);

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET publication_status = N'PUBLISHED', published_revision_id = @revisionId, published_at = SYSUTCDATETIME()
        WHERE id = @articleId
      `);

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET publication_status = N'UNPUBLISHED', unpublished_at = SYSUTCDATETIME()
        WHERE id = @articleId
      `);

    await assert.rejects(
      () =>
        pool
          .request()
          .input("articleId", sql.UniqueIdentifier, articleId)
          .query(`
            UPDATE dbo.marketing_blog_articles
            SET slug_locked = 0
            WHERE id = @articleId
          `),
      /50188|slug lock cannot be removed/i,
    );
  });

  it("F03 — revisiones APPROVED no se pueden modificar ni eliminar", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const revisionId = randomUUID();
    const slug = `f03-${randomUUID().slice(0, 8)}`;
    const digest = sha(baseContent());

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), slug)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId)
      `);

    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("digest", sql.Char(64), digest)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown,
          content_sha256, author_user_id, approved_by_user_id, approved_at
        )
        VALUES (
          @revisionId, @articleId, 1, N'APPROVED', N'Título', N'cuerpo', @digest,
          @userId, @userId, SYSUTCDATETIME()
        )
      `);

    await assert.rejects(
      () =>
        pool
          .request()
          .input("revisionId", sql.UniqueIdentifier, revisionId)
          .query(`
            UPDATE dbo.marketing_blog_article_revisions
            SET title = N'Cambio prohibido'
            WHERE id = @revisionId
          `),
      /50188|immutable/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("revisionId", sql.UniqueIdentifier, revisionId)
          .query(`DELETE FROM dbo.marketing_blog_article_revisions WHERE id = @revisionId`),
      /50188|cannot be deleted/i,
    );
  });

  it("F09 — article_id de revisión es inmutable y FK compuesta protege punteros", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const otherArticleId = randomUUID();
    const revisionId = randomUUID();
    const slug = `f09-${randomUUID().slice(0, 8)}`;
    const otherSlug = `f09b-${randomUUID().slice(0, 8)}`;
    const digest = sha(baseContent());

    for (const [id, articleSlug] of [
      [articleId, slug],
      [otherArticleId, otherSlug],
    ] as const) {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, id)
        .input("articleSlug", sql.NVarChar(120), articleSlug)
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
          VALUES (@id, @articleSlug, @userId)
        `);
    }

    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("digest", sql.Char(64), digest)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown,
          content_sha256, author_user_id, approved_by_user_id, approved_at
        )
        VALUES (
          @revisionId, @articleId, 1, N'APPROVED', N'Título', N'cuerpo', @digest,
          @userId, @userId, SYSUTCDATETIME()
        )
      `);

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET publication_status = N'PUBLISHED', published_revision_id = @revisionId, published_at = SYSUTCDATETIME()
        WHERE id = @articleId
      `);

    await assert.rejects(
      () =>
        pool
          .request()
          .input("revisionId", sql.UniqueIdentifier, revisionId)
          .input("otherArticleId", sql.UniqueIdentifier, otherArticleId)
          .query(`
            UPDATE dbo.marketing_blog_article_revisions
            SET article_id = @otherArticleId
            WHERE id = @revisionId
          `),
      /50188|identity and belonging are immutable|FOREIGN KEY|conflicted/i,
    );
  });

  it("F10 — revisiones APPROVED no permiten cambio de id ni updates multifila", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const approvedId = randomUUID();
    const draftId = randomUUID();
    const newApprovedId = randomUUID();
    const slug = `f10-${randomUUID().slice(0, 8)}`;
    const digest = sha(baseContent());

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), slug)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId)
      `);

    for (const [revisionId, revisionNumber, status] of [
      [approvedId, 1, "APPROVED"],
      [draftId, 2, "DRAFT"],
    ] as const) {
      await pool
        .request()
        .input("revisionId", sql.UniqueIdentifier, revisionId)
        .input("articleId", sql.UniqueIdentifier, articleId)
        .input("revisionNumber", sql.Int, revisionNumber)
        .input("digest", sql.Char(64), digest)
        .input("status", sql.NVarChar(30), status)
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.marketing_blog_article_revisions (
            id, article_id, revision_number, workflow_status, title, body_markdown,
            content_sha256, author_user_id, approved_by_user_id, approved_at
          )
          VALUES (
            @revisionId, @articleId, @revisionNumber, @status, N'Título', N'cuerpo', @digest, @userId,
            CASE WHEN @status = N'APPROVED' THEN @userId ELSE NULL END,
            CASE WHEN @status = N'APPROVED' THEN SYSUTCDATETIME() ELSE NULL END
          )
        `);
    }

    await assert.rejects(
      () =>
        pool
          .request()
          .input("newApprovedId", sql.UniqueIdentifier, newApprovedId)
          .input("approvedId", sql.UniqueIdentifier, approvedId)
          .query(`
            UPDATE dbo.marketing_blog_article_revisions
            SET id = @newApprovedId
            WHERE id = @approvedId
          `),
      /50188|cannot change identity|immutable/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("approvedId", sql.UniqueIdentifier, approvedId)
          .input("draftId", sql.UniqueIdentifier, draftId)
          .query(`
            UPDATE dbo.marketing_blog_article_revisions
            SET title = N'Lote'
            WHERE id IN (@approvedId, @draftId)
          `),
      /50188|immutable|cannot change identity/i,
    );
  });

  it("F12 — id, article_id y revision_number son inmutables en DRAFT y PENDING_REVIEW", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const otherArticleId = randomUUID();
    const draftId = randomUUID();
    const pendingId = randomUUID();
    const newDraftId = randomUUID();
    const slug = `f12-${randomUUID().slice(0, 8)}`;
    const otherSlug = `f12b-${randomUUID().slice(0, 8)}`;
    const digest = sha(baseContent());

    for (const [id, articleSlug] of [
      [articleId, slug],
      [otherArticleId, otherSlug],
    ] as const) {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, id)
        .input("articleSlug", sql.NVarChar(120), articleSlug)
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
          VALUES (@id, @articleSlug, @userId)
        `);
    }

    for (const [revisionId, revisionNumber, status] of [
      [draftId, 1, "DRAFT"],
      [pendingId, 2, "PENDING_REVIEW"],
    ] as const) {
      await pool
        .request()
        .input("revisionId", sql.UniqueIdentifier, revisionId)
        .input("articleId", sql.UniqueIdentifier, articleId)
        .input("revisionNumber", sql.Int, revisionNumber)
        .input("digest", sql.Char(64), digest)
        .input("status", sql.NVarChar(30), status)
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.marketing_blog_article_revisions (
            id, article_id, revision_number, workflow_status, title, body_markdown,
            content_sha256, author_user_id
          )
          VALUES (
            @revisionId, @articleId, @revisionNumber, @status, N'Título', N'cuerpo', @digest, @userId
          )
        `);
    }

    await assert.rejects(
      () =>
        pool
          .request()
          .input("newDraftId", sql.UniqueIdentifier, newDraftId)
          .input("draftId", sql.UniqueIdentifier, draftId)
          .query(`
            UPDATE dbo.marketing_blog_article_revisions
            SET id = @newDraftId
            WHERE id = @draftId
          `),
      /50188|revision id is immutable/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("pendingId", sql.UniqueIdentifier, pendingId)
          .input("otherArticleId", sql.UniqueIdentifier, otherArticleId)
          .query(`
            UPDATE dbo.marketing_blog_article_revisions
            SET article_id = @otherArticleId, revision_number = 99
            WHERE id = @pendingId
          `),
      /50188|identity and belonging are immutable/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("newDraftId", sql.UniqueIdentifier, randomUUID())
          .input("draftId", sql.UniqueIdentifier, draftId)
          .input("otherArticleId", sql.UniqueIdentifier, otherArticleId)
          .query(`
            UPDATE dbo.marketing_blog_article_revisions
            SET id = @newDraftId, article_id = @otherArticleId
            WHERE id = @draftId
          `),
      /50188|revision id is immutable|identity and belonging are immutable/i,
    );
  });

  it("F13 — slug con formato estricto y comparación exacta cuando está bloqueado", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const revisionId = randomUUID();
    const base = `f13-${randomUUID().slice(0, 6)}`;
    const digest = sha(baseContent());

    for (const badSlug of [`${base}-UPPER`, `${base}-ácento`, `${base}-trail `]) {
      await assert.rejects(
        () =>
          pool
            .request()
            .input("articleId", sql.UniqueIdentifier, randomUUID())
            .input("slug", sql.NVarChar(120), badSlug)
            .input("userId", sql.UniqueIdentifier, userId)
            .query(`
              INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
              VALUES (@articleId, @slug, @userId)
            `),
        /50188|slug format is invalid|CK_marketing_blog_articles_slug_format|CHECK/i,
      );
    }

    const validSlug = `${base}-ok`;
    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), validSlug)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId)
      `);

    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("digest", sql.Char(64), digest)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown,
          content_sha256, author_user_id, approved_by_user_id, approved_at
        )
        VALUES (
          @revisionId, @articleId, 1, N'APPROVED', N'Título', N'cuerpo', @digest,
          @userId, @userId, SYSUTCDATETIME()
        )
      `);

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET publication_status = N'PUBLISHED', published_revision_id = @revisionId, published_at = SYSUTCDATETIME()
        WHERE id = @articleId
      `);

    await assert.rejects(
      () =>
        pool
          .request()
          .input("articleId", sql.UniqueIdentifier, articleId)
          .input("slugWithTrail", sql.NVarChar(120), `${validSlug} `)
          .query(`
            UPDATE dbo.marketing_blog_articles
            SET slug = @slugWithTrail
            WHERE id = @articleId
          `),
      /50188|slug format is invalid|slug is immutable|CK_marketing_blog_articles_slug_format|CHECK/i,
    );

    const visuallySimilarUpper = `${validSlug.slice(0, -2)}${validSlug.slice(-2).toUpperCase()}`;
    if (visuallySimilarUpper !== validSlug) {
      await assert.rejects(
        () =>
          pool
            .request()
            .input("articleId", sql.UniqueIdentifier, articleId)
            .input("slugCase", sql.NVarChar(120), visuallySimilarUpper)
            .query(`
              UPDATE dbo.marketing_blog_articles
              SET slug = @slugCase
              WHERE id = @articleId
            `),
        /50188|slug format is invalid|slug is immutable|CK_marketing_blog_articles_slug_format|CHECK/i,
      );
    }

    const triggerDefinition = await pool.request().query(`
      SELECT CAST(OBJECT_DEFINITION(OBJECT_ID(N'dbo.TR_marketing_blog_articles_slug_lock')) AS NVARCHAR(MAX)) AS body
    `);
    const body = String(triggerDefinition.recordset[0]?.body ?? "");
    assert.match(body, /DATALENGTH\(i\.slug\)\s*<>\s*DATALENGTH\(d\.slug\)/i);
  });

  it("F05 — exige un único actor y revision_id coherente en action logs", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const credentialId = randomUUID();
    const articleId = randomUUID();
    const otherArticleId = randomUUID();
    const revisionId = randomUUID();
    const slug = `f05-${randomUUID().slice(0, 8)}`;
    const otherSlug = `f05b-${randomUUID().slice(0, 8)}`;
    const digest = sha(baseContent());

    await pool
      .request()
      .input("credentialId", sql.UniqueIdentifier, credentialId)
      .query(`
        INSERT INTO dbo.marketing_blog_integration_credentials (id, name, key_prefix, integration_identity_id)
        VALUES (@credentialId, N'test', N'tst', @credentialId)
      `);

    for (const [id, articleSlug, actorUser] of [
      [articleId, slug, userId],
      [otherArticleId, otherSlug, userId],
    ] as const) {
      await pool
        .request()
        .input("id", sql.UniqueIdentifier, id)
        .input("articleSlug", sql.NVarChar(120), articleSlug)
        .input("actorUser", sql.UniqueIdentifier, actorUser)
        .query(`
          INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
          VALUES (@id, @articleSlug, @actorUser)
        `);
    }

    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .input("otherArticleId", sql.UniqueIdentifier, otherArticleId)
      .input("digest", sql.Char(64), digest)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown,
          content_sha256, author_user_id
        )
        VALUES (
          @revisionId, @otherArticleId, 1, N'DRAFT', N'Título', N'cuerpo', @digest, @userId
        )
      `);

    await assert.rejects(
      () =>
        pool
          .request()
          .input("articleId", sql.UniqueIdentifier, articleId)
          .input("userId", sql.UniqueIdentifier, userId)
          .input("credentialId", sql.UniqueIdentifier, credentialId)
          .query(`
            INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id, created_by_credential_id)
            VALUES (NEWID(), N'f05-bad-${randomUUID().slice(0, 6)}', @userId, @credentialId)
          `),
      /CK_marketing_blog_articles_created_by_xor|CHECK/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("articleId", sql.UniqueIdentifier, articleId)
          .input("userId", sql.UniqueIdentifier, userId)
          .input("credentialId", sql.UniqueIdentifier, credentialId)
          .query(`
            INSERT INTO dbo.marketing_blog_action_logs (article_id, action, actor_user_id, actor_credential_id)
            VALUES (@articleId, N'BAD', @userId, @credentialId)
          `),
      /CK_marketing_blog_action_logs_actor|CHECK/i,
    );

    await assert.rejects(
      () =>
        pool
          .request()
          .input("articleId", sql.UniqueIdentifier, articleId)
          .input("revisionId", sql.UniqueIdentifier, revisionId)
          .input("userId", sql.UniqueIdentifier, userId)
          .query(`
            INSERT INTO dbo.marketing_blog_action_logs (article_id, revision_id, action, actor_user_id)
            VALUES (@articleId, @revisionId, N'BAD_SCOPE', @userId)
          `),
      /50188|action log revision must belong|FK_marketing_blog_action_logs_article_revision_pair|FOREIGN KEY/i,
    );
  });

  it("F07 — APPROVED exige approved_by_user_id y approved_at", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const revisionId = randomUUID();
    const slug = `f07-${randomUUID().slice(0, 8)}`;
    const digest = sha(baseContent());

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), slug)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId)
      `);

    await assert.rejects(
      () =>
        pool
          .request()
          .input("revisionId", sql.UniqueIdentifier, revisionId)
          .input("articleId", sql.UniqueIdentifier, articleId)
          .input("digest", sql.Char(64), digest)
          .input("userId", sql.UniqueIdentifier, userId)
          .query(`
            INSERT INTO dbo.marketing_blog_article_revisions (
              id, article_id, revision_number, workflow_status, title, body_markdown,
              content_sha256, author_user_id
            )
            VALUES (
              @revisionId, @articleId, 1, N'APPROVED', N'Título', N'cuerpo', @digest, @userId
            )
          `),
      /CK_marketing_blog_article_revisions_approved_metadata|CHECK/i,
    );
  });

  it("keeps published body while a pending revision exists", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const articleId = randomUUID();
    const publishedRevisionId = randomUUID();
    const pendingRevisionId = randomUUID();
    const slug = `live-${randomUUID().slice(0, 8)}`;

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), slug)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId)
      `);

    for (const [revisionId, revisionNumber, body, status] of [
      [publishedRevisionId, 1, "v1", "APPROVED"],
      [pendingRevisionId, 2, "v2", "PENDING_REVIEW"],
    ] as const) {
      const content = baseContent({ bodyMarkdown: body, title: body });
      await pool
        .request()
        .input("revisionId", sql.UniqueIdentifier, revisionId)
        .input("articleId", sql.UniqueIdentifier, articleId)
        .input("revisionNumber", sql.Int, revisionNumber)
        .input("body", sql.NVarChar(sql.MAX), body)
        .input("digest", sql.Char(64), sha(content))
        .input("status", sql.NVarChar(30), status)
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.marketing_blog_article_revisions (
            id, article_id, revision_number, workflow_status, title, body_markdown,
            content_sha256, author_user_id, approved_by_user_id, approved_at
          )
          VALUES (
            @revisionId, @articleId, @revisionNumber, @status, @body, @body, @digest, @userId,
            CASE WHEN @status = N'APPROVED' THEN @userId ELSE NULL END,
            CASE WHEN @status = N'APPROVED' THEN SYSUTCDATETIME() ELSE NULL END
          )
        `);
    }

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("publishedRevisionId", sql.UniqueIdentifier, publishedRevisionId)
      .input("pendingRevisionId", sql.UniqueIdentifier, pendingRevisionId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET
          publication_status = N'PUBLISHED',
          published_revision_id = @publishedRevisionId,
          pending_revision_id = @pendingRevisionId,
          published_at = SYSUTCDATETIME()
        WHERE id = @articleId
      `);

    const row = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        SELECT pub.body_markdown AS published_body, pend.body_markdown AS pending_body
        FROM dbo.marketing_blog_articles a
        INNER JOIN dbo.marketing_blog_article_revisions pub ON pub.id = a.published_revision_id
        INNER JOIN dbo.marketing_blog_article_revisions pend ON pend.id = a.pending_revision_id
        WHERE a.id = @articleId
      `);

    assert.equal(row.recordset[0]?.published_body, "v1");
    assert.equal(row.recordset[0]?.pending_body, "v2");
  });

  it("F06 — rollback bloqueado si hay revisiones", async () => {
    const credentials = resolveTestSqlProvisionCredentials();
    const handle = await createEphemeralIntegrationDatabase(credentials);
    try {
      await bootstrapEphemeralIntegrationDatabase(handle);
      const pool = handle.pool;
      await seedIntegrationFixturesOnPool(pool);
      const userId = await resolveAnyActiveUserId(pool);
      const articleId = randomUUID();
      const revisionId = randomUUID();
      const slug = `f06-${randomUUID().slice(0, 8)}`;
      const digest = sha(baseContent());

      await pool
        .request()
        .input("articleId", sql.UniqueIdentifier, articleId)
        .input("slug", sql.NVarChar(120), slug)
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
          VALUES (@articleId, @slug, @userId)
        `);

      await pool
        .request()
        .input("revisionId", sql.UniqueIdentifier, revisionId)
        .input("articleId", sql.UniqueIdentifier, articleId)
        .input("digest", sql.Char(64), digest)
        .input("userId", sql.UniqueIdentifier, userId)
        .query(`
          INSERT INTO dbo.marketing_blog_article_revisions (
            id, article_id, revision_number, workflow_status, title, body_markdown,
            content_sha256, author_user_id
          )
          VALUES (
            @revisionId, @articleId, 1, N'DRAFT', N'Título', N'cuerpo', @digest, @userId
          )
        `);

      await assert.rejects(
        () => applyMarketingBlogRollbackStack(pool),
        /50188|Rollback blocked: marketing_blog_(articles|article_revisions) contains rows/i,
      );
    } finally {
      await destroyEphemeralIntegrationDatabase(handle);
    }
  });

  it("rolls back and reapplies 188 on a fresh ephemeral database", async () => {
    const credentials = resolveTestSqlProvisionCredentials();
    const handle = await createEphemeralIntegrationDatabase(credentials);
    try {
      const pool = handle.pool;
      await runMigrationsOnPool(pool);
      assert.equal(await tableExists(pool, "marketing_blog_articles"), true);

      await applyMarketingBlogRollbackStack(pool);
      assert.equal(await tableExists(pool, "marketing_blog_articles"), false);

      await clearMarketingBlogMigrationRegistry(pool);
      await runMigrationsOnPool(pool);
      assert.equal(await tableExists(pool, "marketing_blog_articles"), true);
    } finally {
      await destroyEphemeralIntegrationDatabase(handle);
    }
  });
});