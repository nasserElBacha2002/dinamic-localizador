/**
 * DIN-590 Fase 2C — migration 189 published_content_at.
 * Enable: RUN_DB_INTEGRATION_TESTS=true
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import sql from "mssql";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../test-helpers/integration-test";
import { getPool } from "./connection";
import { applySqlScriptInTransaction, stripLegacyDatabaseUse } from "./run-migrations";

const migrationsDir =
  process.env.MIGRATIONS_DIR?.trim() || join(process.cwd(), "..", "database", "migrations");

const read189Forward = (): string =>
  readFileSync(join(migrationsDir, "189_marketing_blog_published_content_at.sql"), "utf8");

const read189Rollback = (): string =>
  readFileSync(
    join(migrationsDir, "rollback", "189_marketing_blog_published_content_at_rollback.sql"),
    "utf8",
  );

const columnExists = async (column: string): Promise<boolean> => {
  const result = await getPool()
    .request()
    .input("column", sql.NVarChar(128), column)
    .query(`
      SELECT 1 AS found
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = N'dbo'
        AND TABLE_NAME = N'marketing_blog_articles'
        AND COLUMN_NAME = @column
    `);
  return Boolean(result.recordset[0]);
};

const resolveAnyActiveUserId = async (pool: sql.ConnectionPool): Promise<string> => {
  const result = await pool.request().query(`SELECT TOP 1 id FROM dbo.users WHERE active = 1`);
  const id = result.recordset[0]?.id as string | undefined;
  assert.ok(id, "ephemeral database must include at least one active user");
  return id;
};

describeDatabaseIntegration("migration 189 marketing blog published_content_at", () => {
  before(async () => {
    await setupDatabaseIntegration();
    assert.equal(await columnExists("published_content_at"), true);
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("F31 — forward migration is idempotent and backfills published rows", async () => {
    const pool = getPool();
    const forward = stripLegacyDatabaseUse(read189Forward());
    await applySqlScriptInTransaction(pool, forward);
    assert.equal(await columnExists("published_content_at"), true);

    const userId = await resolveAnyActiveUserId(pool);
    const slug = `m189-${randomUUID().slice(0, 8)}`;
    const articleId = randomUUID();
    const revisionId = randomUUID();
    const publishedAt = new Date("2024-06-01T12:00:00.000Z");

    await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("slug", sql.NVarChar(120), slug)
      .input("revisionId", sql.UniqueIdentifier, revisionId)
      .input("userId", sql.UniqueIdentifier, userId)
      .input("publishedAt", sql.DateTime2, publishedAt)
      .query(`
        INSERT INTO dbo.marketing_blog_articles (id, slug, created_by_user_id)
        VALUES (@articleId, @slug, @userId);

        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown, content_sha256,
          author_user_id, approved_by_user_id, approved_at
        )
        VALUES (
          @revisionId, @articleId, 1, N'APPROVED', N'T', N'body',
          REPLICATE(N'0', 64), @userId, @userId, SYSUTCDATETIME()
        );

        UPDATE dbo.marketing_blog_articles
        SET
          publication_status = N'PUBLISHED',
          published_revision_id = @revisionId,
          published_at = @publishedAt,
          published_content_at = NULL
        WHERE id = @articleId;
      `);

    await applySqlScriptInTransaction(pool, forward);

    const row = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        SELECT published_at, published_content_at
        FROM dbo.marketing_blog_articles
        WHERE id = @articleId
      `);
    assert.equal(
      new Date(row.recordset[0]?.published_content_at as Date).toISOString(),
      publishedAt.toISOString(),
    );
  });

  it("F31 — rollback then forward restores published_content_at", async () => {
    const pool = getPool();
    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read189Rollback()));
    assert.equal(await columnExists("published_content_at"), false);

    await applySqlScriptInTransaction(pool, stripLegacyDatabaseUse(read189Forward()));
    assert.equal(await columnExists("published_content_at"), true);
  });
});