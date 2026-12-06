/**
 * DIN-590 Fase 2B — marketing blog repositories (migration 188).
 * Enable: RUN_DB_INTEGRATION_TESTS=true
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import sql from "mssql";
import { getPool } from "../../database/connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { computeBlogApprovableContentSha256 } from "../../utils/marketing/blog-approvable-content-sha256";
import { marketingBlogActionLogRepository } from "./marketing-blog-action-log.repository";
import { marketingBlogArticleRepository } from "./marketing-blog-article.repository";
import { marketingBlogRevisionRepository } from "./marketing-blog-revision.repository";

const resolveAnyActiveUserId = async (pool: sql.ConnectionPool): Promise<string> => {
  const result = await pool.request().query(`
    SELECT TOP 1 id FROM dbo.users WHERE active = 1
  `);
  const id = result.recordset[0]?.id as string | undefined;
  assert.ok(id, "ephemeral database must include at least one active user");
  return id;
};

const baseContent = (body: string) => ({
  title: "Título",
  summary: null as string | null,
  bodyMarkdown: body,
  heroImageObjectKey: null as string | null,
  heroImageAlt: null as string | null,
  metaTitle: null as string | null,
  metaDescription: null as string | null,
});

describeDatabaseIntegration("marketing blog repositories", () => {
  before(async () => {
    await setupDatabaseIntegration();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("creates articles and lists them with filters", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-${randomUUID().slice(0, 8)}`;

    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });
    assert.equal(article.slug, slug);
    assert.equal(article.publicationStatus, "DRAFT");

    const listed = await marketingBlogArticleRepository.list({
      publicationStatus: "DRAFT",
      slugPrefix: slug.slice(0, 6),
      limit: 20,
      offset: 0,
    });
    assert.ok(listed.items.some((row) => row.id === article.id));
    assert.ok(listed.total >= 1);
  });

  it("allocates revision numbers safely and stores canonical content hash", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-rev-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });

    const content = baseContent("v1");
    const revision = await marketingBlogRevisionRepository.createWithNextNumber({
      articleId: article.id,
      content,
      authorUserId: userId,
    });
    assert.equal(revision.revisionNumber, 1);
    assert.equal(revision.contentSha256, computeBlogApprovableContentSha256(content));

    const revision2 = await marketingBlogRevisionRepository.createWithNextNumber({
      articleId: article.id,
      content: baseContent("v2"),
      authorUserId: userId,
    });
    assert.equal(revision2.revisionNumber, 2);
  });

  it("editing a pending draft does not modify the published revision body", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-live-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });

    const publishedContent = baseContent("live-body");
    const approvedId = randomUUID();
    const digest = computeBlogApprovableContentSha256(publishedContent);

    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, approvedId)
      .input("articleId", sql.UniqueIdentifier, article.id)
      .input("digest", sql.Char(64), digest)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        INSERT INTO dbo.marketing_blog_article_revisions (
          id, article_id, revision_number, workflow_status, title, body_markdown,
          content_sha256, author_user_id, approved_by_user_id, approved_at
        )
        VALUES (
          @revisionId, @articleId, 1, N'APPROVED', N'Título', N'live-body', @digest, @userId, @userId, SYSUTCDATETIME()
        )
      `);

    const tx = new sql.Transaction(pool);
    await tx.begin();
    await marketingBlogArticleRepository.applyPublishedRevision(tx, {
      articleId: article.id,
      publishedRevisionId: approvedId,
    });
    await tx.commit();

    const pending = await marketingBlogRevisionRepository.createWithNextNumber({
      articleId: article.id,
      content: baseContent("draft-body"),
      authorUserId: userId,
      workflowStatus: "PENDING_REVIEW",
    });

    const txPending = new sql.Transaction(pool);
    await txPending.begin();
    await marketingBlogArticleRepository.setPendingRevision(txPending, article.id, pending.id);
    await txPending.commit();

    await marketingBlogRevisionRepository.updatePrivateRevision({
      revisionId: pending.id,
      content: baseContent("draft-body-edited"),
      expectedContentSha256: pending.contentSha256,
    });

    const publicRow = await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug);
    assert.equal(publicRow?.bodyMarkdown, "live-body");

    await assert.rejects(
      () =>
        marketingBlogRevisionRepository.updatePrivateRevision({
          revisionId: approvedId,
          content: baseContent("must-not-change"),
          expectedContentSha256: digest,
        }),
      /cannot be edited/i,
    );
  });

  it("returns only approved published content for public slug lookup", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-pub-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });

    const draftOnly = await marketingBlogRevisionRepository.createWithNextNumber({
      articleId: article.id,
      content: baseContent("only-draft"),
      authorUserId: userId,
    });
    assert.equal(await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug), null);

    const approvedId = draftOnly.id;
    await pool
      .request()
      .input("revisionId", sql.UniqueIdentifier, approvedId)
      .input("userId", sql.UniqueIdentifier, userId)
      .query(`
        UPDATE dbo.marketing_blog_article_revisions
        SET workflow_status = N'APPROVED', approved_by_user_id = @userId, approved_at = SYSUTCDATETIME()
        WHERE id = @revisionId
      `);

    const tx = new sql.Transaction(pool);
    await tx.begin();
    await marketingBlogArticleRepository.applyPublishedRevision(tx, {
      articleId: article.id,
      publishedRevisionId: approvedId,
    });
    await tx.commit();

    const publicRow = await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug);
    assert.ok(publicRow);
    assert.equal(publicRow.bodyMarkdown, "only-draft");
    assert.equal(publicRow.publicationStatus, "PUBLISHED");
    assert.deepEqual(Object.keys(publicRow).sort(), [
      "bodyMarkdown",
      "heroImageAlt",
      "heroImageObjectKey",
      "metaDescription",
      "metaTitle",
      "publicationStatus",
      "publishedAt",
      "publishedContentAt",
      "revisionNumber",
      "slug",
      "summary",
      "title",
    ]);
  });

  it("records action history for an article", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-log-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });

    await marketingBlogActionLogRepository.insert({
      articleId: article.id,
      action: "ARTICLE_CREATED",
      actorUserId: userId,
    });

    const logs = await marketingBlogActionLogRepository.listByArticle(article.id, {
      limit: 10,
      offset: 0,
    });
    assert.equal(logs.total, 1);
    assert.equal(logs.items[0]?.action, "ARTICLE_CREATED");
  });

  it("serializes concurrent revision number allocation", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-conc-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });

    const runOne = async () =>
      marketingBlogRevisionRepository.createWithNextNumber({
        articleId: article.id,
        content: baseContent(`body-${randomUUID().slice(0, 4)}`),
        authorUserId: userId,
      });

    const [a, b] = await Promise.all([runOne(), runOne()]);
    const numbers = [a.revisionNumber, b.revisionNumber].sort((x, y) => x - y);
    assert.deepEqual(numbers, [1, 2]);
  });

  it("stores empty summary and matches canonical hash on read", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-hash-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });
    const content = {
      title: "Título",
      summary: "",
      bodyMarkdown: "body",
      heroImageObjectKey: "",
      heroImageAlt: null,
      metaTitle: "",
      metaDescription: null,
    };
    const revision = await marketingBlogRevisionRepository.createWithNextNumber({
      articleId: article.id,
      content,
      authorUserId: userId,
    });
    assert.equal(revision.summary, "");
    assert.equal(revision.contentSha256, computeBlogApprovableContentSha256(content));
  });

  it("rolls back private revision update when an external transaction fails", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-tx-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });
    const revision = await marketingBlogRevisionRepository.createWithNextNumber({
      articleId: article.id,
      content: baseContent("before"),
      authorUserId: userId,
    });

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await marketingBlogRevisionRepository.updatePrivateRevision(
        {
          revisionId: revision.id,
          content: baseContent("after-tx"),
          expectedContentSha256: revision.contentSha256,
        },
        tx,
      );
      await marketingBlogActionLogRepository.insert(
        {
          articleId: article.id,
          revisionId: revision.id,
          action: "REVISION_EDIT",
          actorUserId: userId,
        },
        tx,
      );
      throw new Error("force rollback");
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "force rollback") {
        await tx.rollback();
        throw error;
      }
      await tx.rollback();
    }

    const reloaded = await marketingBlogRevisionRepository.findById(revision.id);
    assert.equal(reloaded?.bodyMarkdown, "before");

    const logCount = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, article.id)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId AND action = N'REVISION_EDIT'
      `);
    assert.equal(Number(logCount.recordset[0]?.total ?? 0), 0);
  });

  it("returns deterministic pagination with valid limits", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `repo-page-${randomUUID().slice(0, 8)}`;
    const article = await marketingBlogArticleRepository.insert({
      slug,
      createdByUserId: userId,
    });

    for (let i = 0; i < 3; i += 1) {
      await marketingBlogRevisionRepository.createWithNextNumber({
        articleId: article.id,
        content: baseContent(`page-${i}`),
        authorUserId: userId,
      });
    }

    const page = await marketingBlogRevisionRepository.listByArticle(article.id, {
      limit: 0,
      offset: -1,
    });
    assert.equal(page.items.length, 1);
    assert.ok(page.total >= 3);

    const page2 = await marketingBlogRevisionRepository.listByArticle(article.id, {
      limit: 2,
      offset: 1,
    });
    assert.equal(page2.items.length, 2);
    assert.equal(page2.items[0]!.revisionNumber, page2.items[1]!.revisionNumber + 1);
  });
});