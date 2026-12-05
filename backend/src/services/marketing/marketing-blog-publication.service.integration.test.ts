/**
 * DIN-590 Fase 2C — marketing blog publication service.
 * Enable: RUN_DB_INTEGRATION_TESTS=true
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { createDedicatedDatabaseConnection, getPool } from "../../database/connection";
import {
  describeDatabaseIntegration,
  setupDatabaseIntegration,
  teardownDatabaseIntegration,
} from "../../test-helpers/integration-test";
import { MARKETING_BLOG_MAX_OFFSET } from "../../utils/marketing/marketing-blog-pagination";
import { marketingBlogActionLogRepository } from "../../repositories/marketing/marketing-blog-action-log.repository";
import { marketingBlogArticleRepository } from "../../repositories/marketing/marketing-blog-article.repository";
import { marketingBlogRevisionRepository } from "../../repositories/marketing/marketing-blog-revision.repository";
import { marketingBlogHumanActor } from "../../types/marketing-blog-actor";
import { marketingBlogPublicationService } from "./marketing-blog-publication.service";

const resolveAnyActiveUserId = async (pool: sql.ConnectionPool): Promise<string> => {
  const result = await pool.request().query(`SELECT TOP 1 id FROM dbo.users WHERE active = 1`);
  const id = result.recordset[0]?.id as string | undefined;
  assert.ok(id, "ephemeral database must include at least one active user");
  return id;
};

const content = (body: string) => ({
  title: "Título",
  summary: null as string | null,
  bodyMarkdown: body,
  heroImageObjectKey: null as string | null,
  heroImageAlt: null as string | null,
  metaTitle: null as string | null,
  metaDescription: null as string | null,
});

describeDatabaseIntegration("marketing blog publication service", () => {
  before(async () => {
    await setupDatabaseIntegration();
  });

  after(async () => {
    await teardownDatabaseIntegration();
  });

  it("runs draft → review → approve → publish with audit trail", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `pub-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("v1"),
      actor,
    });

    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });

    const published = await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    assert.equal(published.publicationStatus, "PUBLISHED");
    assert.equal(published.publishedRevisionId, revision.id);
    assert.ok(published.publishedAt);
    assert.ok(published.publishedContentAt);

    const logs = await marketingBlogActionLogRepository.listByArticle(article.id, {
      limit: 20,
      offset: 0,
    });
    assert.ok(logs.items.some((row) => row.action === "ARTICLE_PUBLISHED"));
  });

  it("rejects approving a stale inspected revision after concurrent edit (F21)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `conc-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("base"),
      actor,
    });
  const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });

    const tx = new sql.Transaction(pool);
    await tx.begin();
    await marketingBlogPublicationService.updateDraft({
      revisionId: revision.id,
      content: content("edited-while-locked"),
      expectedContentSha256: digest,
      actor,
      transaction: tx,
    });

    const approveAttempt = marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    await tx.commit();

    await assert.rejects(approveAttempt, (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, "MARKETING_BLOG_STALE_REVISION");
      return true;
    });
  });

  it("preserves first publishedAt when republishing newer content (F22)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `dates-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("live-v1"),
      actor,
    });
    let digest = revision.contentSha256;

    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    const firstPublish = await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    const firstPublishedAt = firstPublish.publishedAt;
    const firstContentAt = firstPublish.publishedContentAt;

    const draft2 = await marketingBlogPublicationService.startNewDraftAfterPublished({
      articleId: article.id,
      content: content("live-v2"),
      actor,
    });
    digest = draft2.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: draft2.id,
      expectedContentSha256: digest,
      actor,
    });
    const secondPublish = await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: draft2.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    assert.equal(secondPublish.publishedAt, firstPublishedAt);
    assert.notEqual(secondPublish.publishedContentAt, firstContentAt);
    assert.equal(
      (await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug))?.bodyMarkdown,
      "live-v2",
    );
  });

  it("keeps the published revision while a pending draft is edited", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `pending-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("published-body"),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    const pending = await marketingBlogPublicationService.startNewDraftAfterPublished({
      articleId: article.id,
      content: content("pending-body"),
      actor,
    });
    await marketingBlogPublicationService.updateDraft({
      revisionId: pending.id,
      content: content("pending-body-edited"),
      expectedContentSha256: pending.contentSha256,
      actor,
    });

    const publicRow = await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug);
    assert.equal(publicRow?.bodyMarkdown, "published-body");
  });

  it("rolls back service publication and audit log on controlled failure (F27)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `rollback-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("rb"),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    const originalInsert = marketingBlogActionLogRepository.insert.bind(
      marketingBlogActionLogRepository,
    );
    marketingBlogActionLogRepository.insert = async (input, transaction) => {
      if (input.action === "ARTICLE_PUBLISHED") {
        throw new Error("forced audit failure");
      }
      return originalInsert(input, transaction);
    };
    try {
      await assert.rejects(
        () =>
          marketingBlogPublicationService.approveAndPublishRevision({
            articleId: article.id,
            revisionId: revision.id,
            expectedContentSha256: digest,
            approver: actor,
          }),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.equal(error.message, "forced audit failure");
          return true;
        },
      );
    } finally {
      marketingBlogActionLogRepository.insert = originalInsert;
    }

    const reloaded = await marketingBlogArticleRepository.findById(article.id);
    assert.notEqual(reloaded?.publicationStatus, "PUBLISHED");
    const count = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, article.id)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId AND action = N'ARTICLE_PUBLISHED'
      `);
    assert.equal(Number(count.recordset[0]?.total ?? 0), 0);
  });

  it("rolls back approveAndPublish after approval when publication fails (F35)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `f35-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("public-body"),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    const pending = await marketingBlogPublicationService.startNewDraftAfterPublished({
      articleId: article.id,
      content: content("pending-fail"),
      actor,
    });
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: pending.id,
      expectedContentSha256: pending.contentSha256,
      actor,
    });
    const publicBefore = await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug);
    const originalInsert = marketingBlogActionLogRepository.insert.bind(
      marketingBlogActionLogRepository,
    );
    marketingBlogActionLogRepository.insert = async (input, transaction) => {
      if (input.action === "ARTICLE_PUBLISHED") {
        throw new Error("forced publish failure");
      }
      return originalInsert(input, transaction);
    };
    try {
      await assert.rejects(
        () =>
          marketingBlogPublicationService.approveAndPublishRevision({
            articleId: article.id,
            revisionId: pending.id,
            expectedContentSha256: pending.contentSha256,
            approver: actor,
          }),
        /forced publish failure/,
      );
    } finally {
      marketingBlogActionLogRepository.insert = originalInsert;
    }
    const reloadedPending = await marketingBlogRevisionRepository.findById(pending.id);
    assert.equal(reloadedPending?.workflowStatus, "PENDING_REVIEW");
    const publicAfter = await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug);
    assert.equal(publicAfter?.bodyMarkdown, publicBefore?.bodyMarkdown);
    const publishedCount = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, article.id)
      .input("pendingId", sql.UniqueIdentifier, pending.id)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId
          AND action = N'ARTICLE_PUBLISHED'
          AND revision_id = @pendingId
      `);
    assert.equal(Number(publishedCount.recordset[0]?.total ?? 0), 0);
  });

  it("clamps pagination offset to SQL Server range and result size (F20)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `page-${randomUUID().slice(0, 8)}`;
    await marketingBlogArticleRepository.insert({ slug, createdByUserId: userId });

    const listed = await marketingBlogArticleRepository.list({
      slugPrefix: slug,
      limit: 10,
      offset: MARKETING_BLOG_MAX_OFFSET + 99,
    });
    assert.equal(listed.total, 1);
    assert.equal(listed.items.length, 0);
  });

  it("approveAndPublishRevision is atomic from pending review (F25)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `atomic-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("atomic"),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });

    const published = await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    assert.equal(published.publicationStatus, "PUBLISHED");
    const logs = await marketingBlogActionLogRepository.listByArticle(article.id, {
      limit: 10,
      offset: 0,
    });
    assert.ok(logs.items.some((row) => row.action === "REVISION_APPROVED"));
    assert.ok(logs.items.some((row) => row.action === "ARTICLE_PUBLISHED"));
  });

  it("requestChanges and unpublish follow valid transitions", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `flow-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("flow"),
      actor,
    });
    let digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    const withChanges = await marketingBlogPublicationService.requestChanges({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      reviewer: actor,
      note: "Ajustar titular",
    });
    assert.equal(withChanges.workflowStatus, "CHANGES_REQUESTED");

    const edited = await marketingBlogPublicationService.updateDraft({
      revisionId: revision.id,
      content: content("flow-fixed"),
      expectedContentSha256: revision.contentSha256,
      actor,
    });
    digest = edited.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });

    const unpublished = await marketingBlogPublicationService.unpublishArticle({
      articleId: article.id,
      actor,
    });
    assert.equal(unpublished.publicationStatus, "UNPUBLISHED");
  });

  it("rejects archival retry and invalid states without duplicate audit (F26)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `retry-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const { article } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("arch"),
      actor,
    });

    await marketingBlogPublicationService.archiveArticle({ articleId: article.id, actor });
    const logCount = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, article.id)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId AND action = N'ARTICLE_ARCHIVED'
      `);
    assert.equal(Number(logCount.recordset[0]?.total ?? 0), 1);

    await assert.rejects(
      () => marketingBlogPublicationService.archiveArticle({ articleId: article.id, actor }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        return true;
      },
    );

    const afterRetry = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, article.id)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId AND action = N'ARTICLE_ARCHIVED'
      `);
    assert.equal(Number(afterRetry.recordset[0]?.total ?? 0), 1);

    await assert.rejects(
      () =>
        marketingBlogPublicationService.updateDraft({
          revisionId: randomUUID(),
          content: content("nope"),
          expectedContentSha256: "0".repeat(64),
          actor,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        return true;
      },
    );
  });

  it("blocks editorial updates on archived articles (F23)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `arch-ed-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("archived"),
      actor,
    });
    await marketingBlogPublicationService.archiveArticle({ articleId: article.id, actor });
    await assert.rejects(
      () =>
        marketingBlogPublicationService.updateDraft({
          revisionId: revision.id,
          content: content("blocked"),
          expectedContentSha256: revision.contentSha256,
          actor,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "MARKETING_BLOG_INVALID_TRANSITION");
        return true;
      },
    );
  });

  it("prevents replacing an active pending revision when starting a new draft (F24)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `pend-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("live"),
      actor,
    });
    const digest = revision.contentSha256;
    await marketingBlogPublicationService.submitForReview({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      actor,
    });
    await marketingBlogPublicationService.approveAndPublishRevision({
      articleId: article.id,
      revisionId: revision.id,
      expectedContentSha256: digest,
      approver: actor,
    });
    await marketingBlogPublicationService.startNewDraftAfterPublished({
      articleId: article.id,
      content: content("pending"),
      actor,
    });
    await assert.rejects(
      () =>
        marketingBlogPublicationService.startNewDraftAfterPublished({
          articleId: article.id,
          content: content("second-pending"),
          actor,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "MARKETING_BLOG_PENDING_REVISION_EXISTS");
        return true;
      },
    );
  });

  it("F29 — concurrent approve vs edit on independent connections (both orders)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `race-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);

    const setup = async () => {
      const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
        slug: `${slug}-${randomUUID().slice(0, 4)}`,
        content: content("race"),
        actor,
      });
      const digest = revision.contentSha256;
      await marketingBlogPublicationService.submitForReview({
        articleId: article.id,
        revisionId: revision.id,
        expectedContentSha256: digest,
        actor,
      });
      return { article, revision, digest };
    };

    const editHoldsApproveOnDedicatedConnection = async () => {
      const { article, revision, digest } = await setup();
      const dedicated = await createDedicatedDatabaseConnection();
      try {
        const holdTx = new sql.Transaction(dedicated);
        await holdTx.begin();
        await marketingBlogPublicationService.updateDraft({
          revisionId: revision.id,
          content: content("held-edit"),
          expectedContentSha256: digest,
          actor,
          transaction: holdTx,
        });
        const approveAttempt = marketingBlogPublicationService.approveAndPublishRevision({
          articleId: article.id,
          revisionId: revision.id,
          expectedContentSha256: digest,
          approver: actor,
        });
        await holdTx.commit();
        await assert.rejects(approveAttempt, (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.equal(error.code, "MARKETING_BLOG_STALE_REVISION");
          return true;
        });
      } finally {
        await dedicated.close();
      }
    };

    const approveCompletesBeforeStaleEdit = async () => {
      const { article, revision, digest } = await setup();
      await marketingBlogPublicationService.approveAndPublishRevision({
        articleId: article.id,
        revisionId: revision.id,
        expectedContentSha256: digest,
        approver: actor,
      });
      await assert.rejects(
        () =>
          marketingBlogPublicationService.updateDraft({
            revisionId: revision.id,
            content: content("too-late-edit"),
            expectedContentSha256: digest,
            actor,
          }),
        (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.ok(
            error.code === "MARKETING_BLOG_INVALID_TRANSITION" ||
              error.code === "MARKETING_BLOG_OBSOLETE_REVISION",
          );
          return true;
        },
      );
    };

    const doubleApprove = async () => {
      const { article, revision, digest } = await setup();
      const results = await Promise.allSettled([
        marketingBlogPublicationService.approveAndPublishRevision({
          articleId: article.id,
          revisionId: revision.id,
          expectedContentSha256: digest,
          approver: actor,
        }),
        marketingBlogPublicationService.approveAndPublishRevision({
          articleId: article.id,
          revisionId: revision.id,
          expectedContentSha256: digest,
          approver: actor,
        }),
      ]);
      const fulfilled = results.filter((row) => row.status === "fulfilled");
      const rejected = results.filter((row) => row.status === "rejected");
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      const approvedLogs = await marketingBlogActionLogRepository.listByArticle(article.id, {
        limit: 10,
        offset: 0,
      });
      assert.equal(
        approvedLogs.items.filter((row) => row.action === "ARTICLE_PUBLISHED").length,
        1,
      );
    };

    const concurrentDrafts = async () => {
      const { article, revision, digest } = await setup();
      await marketingBlogPublicationService.approveAndPublishRevision({
        articleId: article.id,
        revisionId: revision.id,
        expectedContentSha256: digest,
        approver: actor,
      });
      const results = await Promise.allSettled([
        marketingBlogPublicationService.startNewDraftAfterPublished({
          articleId: article.id,
          content: content("c1"),
          actor,
        }),
        marketingBlogPublicationService.startNewDraftAfterPublished({
          articleId: article.id,
          content: content("c2"),
          actor,
        }),
      ]);
      const fulfilled = results.filter((row) => row.status === "fulfilled");
      const rejected = results.filter((row) => row.status === "rejected");
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
    };

    const approveAcquiresLockBeforeEdit = async () => {
      const { article, revision, digest } = await setup();
      const dedicated = await createDedicatedDatabaseConnection();
      try {
        const holdTx = new sql.Transaction(dedicated);
        await holdTx.begin();
        await new sql.Request(holdTx)
          .input("articleId", sql.UniqueIdentifier, article.id)
          .query(`
            SELECT TOP 1 id
            FROM dbo.marketing_blog_articles WITH (UPDLOCK, ROWLOCK)
            WHERE id = @articleId
          `);
        const approvePromise = marketingBlogPublicationService.approveAndPublishRevision({
          articleId: article.id,
          revisionId: revision.id,
          expectedContentSha256: digest,
          approver: actor,
        });
        const editPromise = marketingBlogPublicationService.updateDraft({
          revisionId: revision.id,
          content: content("race-edit-during-approve"),
          expectedContentSha256: digest,
          actor,
        });
        await holdTx.commit();
        await approvePromise;
        await assert.rejects(editPromise, (error: unknown) => {
          assert.ok(error instanceof AppError);
          assert.ok(
            error.code === "MARKETING_BLOG_STALE_REVISION" ||
              error.code === "MARKETING_BLOG_OBSOLETE_REVISION" ||
              error.code === "MARKETING_BLOG_INVALID_TRANSITION",
          );
          return true;
        });
      } finally {
        await dedicated.close();
      }
    };

    await editHoldsApproveOnDedicatedConnection();
    await approveAcquiresLockBeforeEdit();
    await approveCompletesBeforeStaleEdit();
    await doubleApprove();
    await concurrentDrafts();
  });

  it("F83 — stale draft PATCH does not append success audit entry", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `stale-audit-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("stale-audit"),
      actor,
    });
    const before = await marketingBlogActionLogRepository.listByArticle(article.id, {
      limit: 50,
      offset: 0,
    });
    await assert.rejects(
      () =>
        marketingBlogPublicationService.updateDraft({
          revisionId: revision.id,
          content: content("nope"),
          expectedContentSha256: "0".repeat(64),
          actor,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "MARKETING_BLOG_STALE_REVISION");
        return true;
      },
    );
    const after = await marketingBlogActionLogRepository.listByArticle(article.id, {
      limit: 50,
      offset: 0,
    });
    assert.equal(
      after.items.filter((row) => row.result === "SUCCESS" && row.action === "REVISION_DRAFT_UPDATED").length,
      before.items.filter((row) => row.result === "SUCCESS" && row.action === "REVISION_DRAFT_UPDATED").length,
    );
  });

  it("audit entries reference revisions without storing version snapshots (F30)", async () => {
    const pool = getPool();
    const userId = await resolveAnyActiveUserId(pool);
    const slug = `audit-${randomUUID().slice(0, 8)}`;
    const actor = marketingBlogHumanActor(userId);
    const { article, revision } = await marketingBlogPublicationService.createDraftArticle({
      slug,
      content: content("audit"),
      actor,
    });
    await marketingBlogPublicationService.updateDraft({
      revisionId: revision.id,
      content: content("audit-v2"),
      expectedContentSha256: revision.contentSha256,
      actor,
    });
    const logs = await marketingBlogActionLogRepository.listByArticle(article.id, {
      limit: 10,
      offset: 0,
    });
    const updateLogs = logs.items.filter((row) => row.action === "REVISION_DRAFT_UPDATED");
    assert.equal(updateLogs.length, 1);
    assert.equal(updateLogs[0]?.revisionId, revision.id);
    const stillThere = await marketingBlogRevisionRepository.findById(revision.id);
    assert.equal(stillThere?.bodyMarkdown, "audit-v2");
  });
});