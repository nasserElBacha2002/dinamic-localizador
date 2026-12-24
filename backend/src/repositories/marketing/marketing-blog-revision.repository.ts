import sql from "mssql";
import { randomUUID } from "node:crypto";
import { getPool } from "../../database/connection";
import type {
  MarketingBlogPublicArticleRevision,
  MarketingBlogRevision,
  MarketingBlogWorkflowStatus,
} from "../../types/marketing-blog";
import {
  computeBlogApprovableContentSha256,
  type BlogApprovableContent,
} from "../../utils/marketing/blog-approvable-content-sha256";
import { normalizeMarketingBlogPagination } from "../../utils/marketing/marketing-blog-pagination";
import { isPrivateEditableRevision } from "../../utils/marketing/marketing-blog-revision-policy";
import {
  getDuplicateKeyConstraint,
  isDuplicateKeyError,
} from "../../utils/sql-server-errors";
import { rollbackTransactionSafely } from "../../utils/sql-transaction";
import { marketingBlogArticleRepository } from "./marketing-blog-article.repository";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

/** Preserves empty string; only SQL NULL/undefined become null (F17 / canonical hash alignment). */
export const mapOptionalNvarchar = (value: unknown): string | null => {
  if (value === null || value === undefined) {
    return null;
  }
  return String(value);
};

type MarketingBlogRevisionSummary = Omit<MarketingBlogRevision, "bodyMarkdown">;

const mapRevisionSummary = (row: Record<string, unknown>): MarketingBlogRevisionSummary => ({
  id: String(row.id),
  articleId: String(row.article_id),
  revisionNumber: Number(row.revision_number),
  workflowStatus: String(row.workflow_status) as MarketingBlogWorkflowStatus,
  title: String(row.title),
  summary: mapOptionalNvarchar(row.summary),
  heroImageObjectKey: mapOptionalNvarchar(row.hero_image_object_key),
  heroImageAlt: mapOptionalNvarchar(row.hero_image_alt),
  metaTitle: mapOptionalNvarchar(row.meta_title),
  metaDescription: mapOptionalNvarchar(row.meta_description),
  contentSha256: String(row.content_sha256),
  authorUserId: row.author_user_id ? String(row.author_user_id) : null,
  authorCredentialId: row.author_credential_id ? String(row.author_credential_id) : null,
  submittedAt: row.submitted_at ? toIso(row.submitted_at as Date | string) : null,
  changesRequestedAt: row.changes_requested_at
    ? toIso(row.changes_requested_at as Date | string)
    : null,
  changesRequestedByUserId: row.changes_requested_by_user_id
    ? String(row.changes_requested_by_user_id)
    : null,
  changesRequestNote: mapOptionalNvarchar(row.changes_request_note),
  approvedAt: row.approved_at ? toIso(row.approved_at as Date | string) : null,
  approvedByUserId: row.approved_by_user_id ? String(row.approved_by_user_id) : null,
  createdAt: toIso(row.created_at as Date | string),
  updatedAt: toIso(row.updated_at as Date | string),
});

export const mapMarketingBlogRevisionRow = (row: Record<string, unknown>): MarketingBlogRevision => ({
  ...mapRevisionSummary(row),
  bodyMarkdown: String(row.body_markdown),
});

export const mapMarketingBlogPublicArticleRevisionRow = (
  row: Record<string, unknown>,
): MarketingBlogPublicArticleRevision => ({
  slug: String(row.slug),
  publicationStatus: String(row.publication_status) as MarketingBlogPublicArticleRevision["publicationStatus"],
  publishedAt: row.published_at ? toIso(row.published_at as Date | string) : null,
  publishedContentAt: row.published_content_at
    ? toIso(row.published_content_at as Date | string)
    : null,
  revisionNumber: Number(row.revision_number),
  title: String(row.title),
  summary: mapOptionalNvarchar(row.summary),
  bodyMarkdown: String(row.body_markdown),
  heroImageObjectKey: mapOptionalNvarchar(row.hero_image_object_key),
  heroImageAlt: mapOptionalNvarchar(row.hero_image_alt),
  metaTitle: mapOptionalNvarchar(row.meta_title),
  metaDescription: mapOptionalNvarchar(row.meta_description),
});

export type MarketingBlogRevisionContentInput = BlogApprovableContent;

export type MarketingBlogRevisionInsert = {
  id?: string;
  articleId: string;
  workflowStatus?: MarketingBlogWorkflowStatus;
  content: MarketingBlogRevisionContentInput;
  authorUserId?: string | null;
  authorCredentialId?: string | null;
};

export type MarketingBlogPrivateRevisionUpdate = {
  revisionId: string;
  content: MarketingBlogRevisionContentInput;
  expectedContentSha256: string;
};

const computeContentSha256 = (content: MarketingBlogRevisionContentInput): string =>
  computeBlogApprovableContentSha256(content);

const allocateNextRevisionNumber = async (
  transaction: sql.Transaction,
  articleId: string,
): Promise<number> => {
  const locked = await marketingBlogArticleRepository.findByIdForUpdate(transaction, articleId);
  if (!locked) {
    throw new Error("Marketing blog article not found.");
  }

  const result = await new sql.Request(transaction)
    .input("articleId", sql.UniqueIdentifier, articleId)
    .query(`
      SELECT ISNULL(MAX(revision_number), 0) + 1 AS next_number
      FROM dbo.marketing_blog_article_revisions WITH (UPDLOCK, HOLDLOCK)
      WHERE article_id = @articleId
    `);
  return Number(result.recordset[0]?.next_number ?? 1);
};

const findRevisionByIdForUpdate = async (
  transaction: sql.Transaction,
  articleId: string,
  revisionId: string,
): Promise<MarketingBlogRevision | null> => {
  const result = await new sql.Request(transaction)
    .input("articleId", sql.UniqueIdentifier, articleId)
    .input("revisionId", sql.UniqueIdentifier, revisionId)
    .query(`
      SELECT TOP 1 *
      FROM dbo.marketing_blog_article_revisions WITH (UPDLOCK, ROWLOCK)
      WHERE id = @revisionId AND article_id = @articleId
    `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  return row ? mapMarketingBlogRevisionRow(row) : null;
};

const insertRevisionRow = async (
  transaction: sql.Transaction,
  input: MarketingBlogRevisionInsert,
  revisionNumber: number,
): Promise<MarketingBlogRevision> => {
  const authorUserId = input.authorUserId ?? null;
  const authorCredentialId = input.authorCredentialId ?? null;
  if ((authorUserId && authorCredentialId) || (!authorUserId && !authorCredentialId)) {
    throw new Error("Marketing blog revision requires exactly one author.");
  }

  const id = input.id ?? randomUUID();
  const workflowStatus = input.workflowStatus ?? "DRAFT";
  const digest = computeContentSha256(input.content);

  await new sql.Request(transaction)
    .input("id", sql.UniqueIdentifier, id)
    .input("articleId", sql.UniqueIdentifier, input.articleId)
    .input("revisionNumber", sql.Int, revisionNumber)
    .input("workflowStatus", sql.NVarChar(30), workflowStatus)
    .input("title", sql.NVarChar(300), input.content.title)
    .input("summary", sql.NVarChar(1000), input.content.summary)
    .input("bodyMarkdown", sql.NVarChar(sql.MAX), input.content.bodyMarkdown)
    .input("heroImageObjectKey", sql.NVarChar(512), input.content.heroImageObjectKey)
    .input("heroImageAlt", sql.NVarChar(300), input.content.heroImageAlt)
    .input("metaTitle", sql.NVarChar(120), input.content.metaTitle)
    .input("metaDescription", sql.NVarChar(320), input.content.metaDescription)
    .input("contentSha256", sql.Char(64), digest)
    .input("authorUserId", sql.UniqueIdentifier, authorUserId)
    .input("authorCredentialId", sql.UniqueIdentifier, authorCredentialId)
    .query(`
      INSERT INTO dbo.marketing_blog_article_revisions (
        id, article_id, revision_number, workflow_status, title, summary, body_markdown,
        hero_image_object_key, hero_image_alt, meta_title, meta_description, content_sha256,
        author_user_id, author_credential_id
      )
      VALUES (
        @id, @articleId, @revisionNumber, @workflowStatus, @title, @summary, @bodyMarkdown,
        @heroImageObjectKey, @heroImageAlt, @metaTitle, @metaDescription, @contentSha256,
        @authorUserId, @authorCredentialId
      )
    `);

  const created = await marketingBlogRevisionRepository.findById(id, transaction);
  if (!created) {
    throw new Error("Marketing blog revision insert returned no row.");
  }
  return created;
};

const updatePrivateRevisionInTransaction = async (
  transaction: sql.Transaction,
  input: MarketingBlogPrivateRevisionUpdate,
): Promise<MarketingBlogRevision> => {
  const revisionPeek = await marketingBlogRevisionRepository.findById(input.revisionId, transaction);
  if (!revisionPeek) {
    throw new Error("Marketing blog revision not found.");
  }

  const article = await marketingBlogArticleRepository.findByIdForUpdate(
    transaction,
    revisionPeek.articleId,
  );
  if (!article) {
    throw new Error("Marketing blog article not found.");
  }

  const revision = await findRevisionByIdForUpdate(
    transaction,
    revisionPeek.articleId,
    input.revisionId,
  );
  if (!revision) {
    throw new Error("Marketing blog revision not found.");
  }

  if (
    !isPrivateEditableRevision({
      revisionId: revision.id,
      workflowStatus: revision.workflowStatus,
      publishedRevisionId: article.publishedRevisionId,
    })
  ) {
    throw new Error("Published or approved revisions cannot be edited.");
  }

  const expectedDigest = input.expectedContentSha256.trim().toLowerCase();
  if (revision.contentSha256 !== expectedDigest) {
    throw new Error("content hash mismatch STALE");
  }

  const digest = computeContentSha256(input.content);
  const updateResult = await new sql.Request(transaction)
    .input("revisionId", sql.UniqueIdentifier, input.revisionId)
    .input("articleId", sql.UniqueIdentifier, revision.articleId)
    .input("publishedRevisionId", sql.UniqueIdentifier, article.publishedRevisionId)
    .input("expectedDigest", sql.Char(64), expectedDigest)
    .input("title", sql.NVarChar(300), input.content.title)
    .input("summary", sql.NVarChar(1000), input.content.summary)
    .input("bodyMarkdown", sql.NVarChar(sql.MAX), input.content.bodyMarkdown)
    .input("heroImageObjectKey", sql.NVarChar(512), input.content.heroImageObjectKey)
    .input("heroImageAlt", sql.NVarChar(300), input.content.heroImageAlt)
    .input("metaTitle", sql.NVarChar(120), input.content.metaTitle)
    .input("metaDescription", sql.NVarChar(320), input.content.metaDescription)
    .input("contentSha256", sql.Char(64), digest)
    .query(`
      UPDATE dbo.marketing_blog_article_revisions
      SET
        title = @title,
        summary = @summary,
        body_markdown = @bodyMarkdown,
        hero_image_object_key = @heroImageObjectKey,
        hero_image_alt = @heroImageAlt,
        meta_title = @metaTitle,
        meta_description = @metaDescription,
        content_sha256 = @contentSha256,
        updated_at = SYSUTCDATETIME()
      WHERE id = @revisionId
        AND article_id = @articleId
        AND workflow_status IN (N'DRAFT', N'PENDING_REVIEW', N'CHANGES_REQUESTED')
        AND (@publishedRevisionId IS NULL OR id <> @publishedRevisionId)
        AND content_sha256 = @expectedDigest
    `);

  if (updateResult.rowsAffected[0] !== 1) {
    throw new Error("content hash mismatch STALE");
  }

  const updated = await marketingBlogRevisionRepository.findById(input.revisionId, transaction);
  if (!updated) {
    throw new Error("Marketing blog revision update returned no row.");
  }
  return updated;
};

export const marketingBlogRevisionRepository = {
  mapRow: mapMarketingBlogRevisionRow,
  mapPublicRow: mapMarketingBlogPublicArticleRevisionRow,

  computeContentSha256,

  async findById(revisionId: string, transaction?: sql.Transaction): Promise<MarketingBlogRevision | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request.input("revisionId", sql.UniqueIdentifier, revisionId).query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_article_revisions
        WHERE id = @revisionId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapMarketingBlogRevisionRow(row) : null;
  },

  async listByArticle(
    articleId: string,
    options: {
      workflowStatus?: MarketingBlogWorkflowStatus;
      limit: number;
      offset: number;
    },
  ): Promise<{ items: MarketingBlogRevisionSummary[]; total: number }> {
    const pool = getPool();
    const countResult = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("workflowStatus", sql.NVarChar(30), options.workflowStatus ?? null)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_article_revisions
        WHERE article_id = @articleId
          AND (@workflowStatus IS NULL OR workflow_status = @workflowStatus)
      `);

    const total = Number(countResult.recordset[0]?.total ?? 0);
    const { limit, offset } = normalizeMarketingBlogPagination(options);

    const result = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("workflowStatus", sql.NVarChar(30), options.workflowStatus ?? null)
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT id, article_id, revision_number, workflow_status, title, summary,
          hero_image_object_key, hero_image_alt, meta_title, meta_description, content_sha256,
          author_user_id, author_credential_id, submitted_at, changes_requested_at,
          changes_requested_by_user_id, changes_request_note, approved_at, approved_by_user_id,
          created_at, updated_at
        FROM dbo.marketing_blog_article_revisions
        WHERE article_id = @articleId
          AND (@workflowStatus IS NULL OR workflow_status = @workflowStatus)
        ORDER BY revision_number DESC, id ASC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    return {
      total,
      items: result.recordset.map((row) => mapRevisionSummary(row as Record<string, unknown>)),
    };
  },

  async listPublishedApproved(options: {
    limit: number;
    offset: number;
  }): Promise<{ total: number; items: MarketingBlogPublicArticleRevision[] }> {
    const pool = getPool();
    const { limit, offset } = normalizeMarketingBlogPagination(options);

    const countResult = await pool.request().query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_articles a
        INNER JOIN dbo.marketing_blog_article_revisions r ON r.id = a.published_revision_id
        WHERE a.publication_status = N'PUBLISHED'
          AND r.workflow_status = N'APPROVED'
      `);
    const total = Number(countResult.recordset[0]?.total ?? 0);

    const result = await pool
      .request()
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT
          a.slug,
          a.publication_status,
          a.published_at,
          a.published_content_at,
          r.revision_number,
          r.title,
          r.summary,
          r.body_markdown,
          r.hero_image_object_key,
          r.hero_image_alt,
          r.meta_title,
          r.meta_description
        FROM dbo.marketing_blog_articles a
        INNER JOIN dbo.marketing_blog_article_revisions r ON r.id = a.published_revision_id
        WHERE a.publication_status = N'PUBLISHED'
          AND r.workflow_status = N'APPROVED'
        ORDER BY a.published_at DESC, a.slug ASC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    return {
      total,
      items: result.recordset.map((row) =>
        mapMarketingBlogPublicArticleRevisionRow(row as Record<string, unknown>),
      ),
    };
  },

  async listPublishedApprovedForSitemap(): Promise<
    Array<{ slug: string; publishedAt: string | null; publishedContentAt: string | null }>
  > {
    const result = await getPool().request().query(`
        SELECT
          a.slug,
          a.published_at AS publishedAt,
          a.published_content_at AS publishedContentAt
        FROM dbo.marketing_blog_articles a
        INNER JOIN dbo.marketing_blog_article_revisions r ON r.id = a.published_revision_id
        WHERE a.publication_status = N'PUBLISHED'
          AND r.workflow_status = N'APPROVED'
        ORDER BY a.published_at DESC, a.slug ASC
      `);
    return result.recordset.map((row) => ({
      slug: String((row as { slug: string }).slug),
      publishedAt: (row as { publishedAt: Date | null }).publishedAt
        ? new Date((row as { publishedAt: Date }).publishedAt).toISOString()
        : null,
      publishedContentAt: (row as { publishedContentAt: Date | null }).publishedContentAt
        ? new Date((row as { publishedContentAt: Date }).publishedContentAt).toISOString()
        : null,
    }));
  },

  /**
   * Exact (case-sensitive) match against the published revision hero key only.
   * Returns the authorized key stored in SQL when visible; null otherwise.
   */
  async findPublishedHeroImageObjectKey(
    objectKey: string,
  ): Promise<{ objectKey: string; articleId: string } | null> {
    if (!objectKey || objectKey !== objectKey.trim()) {
      return null;
    }
    const result = await getPool()
      .request()
      .input("objectKey", sql.NVarChar(512), objectKey)
      .query(`
        SELECT TOP 1
          r.hero_image_object_key AS objectKey,
          a.id AS articleId
        FROM dbo.marketing_blog_articles a
        INNER JOIN dbo.marketing_blog_article_revisions r ON r.id = a.published_revision_id
        WHERE a.publication_status = N'PUBLISHED'
          AND r.workflow_status = N'APPROVED'
          AND r.hero_image_object_key IS NOT NULL
          AND DATALENGTH(r.hero_image_object_key) = DATALENGTH(@objectKey)
          AND r.hero_image_object_key COLLATE Latin1_General_BIN2 = @objectKey COLLATE Latin1_General_BIN2
      `);
    const row = result.recordset[0] as { objectKey: string; articleId: string } | undefined;
    if (!row?.objectKey || !row.articleId) {
      return null;
    }
    return { objectKey: row.objectKey, articleId: row.articleId };
  },

  /** Live public body: published pointer + APPROVED revision only (explicit projection). */
  async findPublishedApprovedBySlug(slug: string): Promise<MarketingBlogPublicArticleRevision | null> {
    const result = await getPool().request().input("slug", sql.NVarChar(120), slug).query(`
        SELECT
          a.slug,
          a.publication_status,
          a.published_at,
          a.published_content_at,
          r.revision_number,
          r.title,
          r.summary,
          r.body_markdown,
          r.hero_image_object_key,
          r.hero_image_alt,
          r.meta_title,
          r.meta_description
        FROM dbo.marketing_blog_articles a
        INNER JOIN dbo.marketing_blog_article_revisions r ON r.id = a.published_revision_id
        WHERE a.slug = @slug
          AND a.publication_status = N'PUBLISHED'
          AND r.workflow_status = N'APPROVED'
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapMarketingBlogPublicArticleRevisionRow(row) : null;
  },

  async createWithNextNumber(
    input: MarketingBlogRevisionInsert,
    transaction?: sql.Transaction,
  ): Promise<MarketingBlogRevision> {
    if (transaction) {
      const revisionNumber = await allocateNextRevisionNumber(transaction, input.articleId);
      return insertRevisionRow(transaction, input, revisionNumber);
    }

    const pool = getPool();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const tx = new sql.Transaction(pool);
      await tx.begin();
      try {
        const revisionNumber = await allocateNextRevisionNumber(tx, input.articleId);
        const created = await insertRevisionRow(tx, input, revisionNumber);
        await tx.commit();
        return created;
      } catch (error) {
        try {
          await tx.rollback();
        } catch {
          return rollbackTransactionSafely(
            tx,
            { operation: "marketing-blog-create-revision" },
            error,
          );
        }
        if (
          isDuplicateKeyError(error) &&
          getDuplicateKeyConstraint(error)?.includes("UQ_marketing_blog_article_revisions_number")
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new Error("Failed to allocate marketing blog revision number after retries.");
  },

  async createWithNextNumberInTransaction(
    transaction: sql.Transaction,
    input: MarketingBlogRevisionInsert,
  ): Promise<MarketingBlogRevision> {
    const revisionNumber = await allocateNextRevisionNumber(transaction, input.articleId);
    return insertRevisionRow(transaction, input, revisionNumber);
  },

  async updatePrivateRevision(
    input: MarketingBlogPrivateRevisionUpdate,
    transaction?: sql.Transaction,
  ): Promise<MarketingBlogRevision> {
    if (transaction) {
      return updatePrivateRevisionInTransaction(transaction, input);
    }

    const pool = getPool();
    const ownedTransaction = new sql.Transaction(pool);
    await ownedTransaction.begin();
    try {
      const updated = await updatePrivateRevisionInTransaction(ownedTransaction, input);
      await ownedTransaction.commit();
      return updated;
    } catch (error) {
      return rollbackTransactionSafely(
        ownedTransaction,
        { operation: "marketing-blog-update-private-revision" },
        error,
      );
    }
  },

  updatePrivateRevisionInTransaction,

  async findByIdForUpdate(
    transaction: sql.Transaction,
    articleId: string,
    revisionId: string,
  ): Promise<MarketingBlogRevision | null> {
    return findRevisionByIdForUpdate(transaction, articleId, revisionId);
  },

  async submitForReviewInTransaction(
    transaction: sql.Transaction,
    input: { articleId: string; revisionId: string },
  ): Promise<MarketingBlogRevision> {
    await marketingBlogArticleRepository.findByIdForUpdate(transaction, input.articleId);
    const revision = await findRevisionByIdForUpdate(
      transaction,
      input.articleId,
      input.revisionId,
    );
    if (!revision) {
      throw new Error("Marketing blog revision not found.");
    }
    const result = await new sql.Request(transaction)
      .input("revisionId", sql.UniqueIdentifier, input.revisionId)
      .input("articleId", sql.UniqueIdentifier, input.articleId)
      .query(`
        UPDATE dbo.marketing_blog_article_revisions
        SET
          workflow_status = N'PENDING_REVIEW',
          submitted_at = SYSUTCDATETIME(),
          updated_at = SYSUTCDATETIME()
        WHERE id = @revisionId
          AND article_id = @articleId
          AND workflow_status IN (N'DRAFT', N'CHANGES_REQUESTED')
      `);
    if (result.rowsAffected[0] !== 1) {
      throw new Error("Marketing blog revision cannot be submitted for review.");
    }
    const updated = await marketingBlogRevisionRepository.findById(input.revisionId, transaction);
    if (!updated) {
      throw new Error("Marketing blog revision not found after submit.");
    }
    return updated;
  },

  async requestChangesInTransaction(
    transaction: sql.Transaction,
    input: {
      articleId: string;
      revisionId: string;
      reviewerUserId: string;
      note: string;
    },
  ): Promise<MarketingBlogRevision> {
    await marketingBlogArticleRepository.findByIdForUpdate(transaction, input.articleId);
    await findRevisionByIdForUpdate(transaction, input.articleId, input.revisionId);
    const result = await new sql.Request(transaction)
      .input("revisionId", sql.UniqueIdentifier, input.revisionId)
      .input("articleId", sql.UniqueIdentifier, input.articleId)
      .input("reviewerUserId", sql.UniqueIdentifier, input.reviewerUserId)
      .input("note", sql.NVarChar(2000), input.note)
      .query(`
        UPDATE dbo.marketing_blog_article_revisions
        SET
          workflow_status = N'CHANGES_REQUESTED',
          changes_requested_at = SYSUTCDATETIME(),
          changes_requested_by_user_id = @reviewerUserId,
          changes_request_note = @note,
          updated_at = SYSUTCDATETIME()
        WHERE id = @revisionId
          AND article_id = @articleId
          AND workflow_status = N'PENDING_REVIEW'
      `);
    if (result.rowsAffected[0] !== 1) {
      throw new Error("Marketing blog revision cannot move to changes requested.");
    }
    const updated = await marketingBlogRevisionRepository.findById(input.revisionId, transaction);
    if (!updated) {
      throw new Error("Marketing blog revision not found after changes requested.");
    }
    return updated;
  },

  async markApprovedInTransaction(
    transaction: sql.Transaction,
    input: {
      articleId: string;
      revisionId: string;
      expectedContentSha256: string;
      approverUserId: string;
    },
  ): Promise<MarketingBlogRevision> {
    await marketingBlogArticleRepository.findByIdForUpdate(transaction, input.articleId);
    const revision = await findRevisionByIdForUpdate(
      transaction,
      input.articleId,
      input.revisionId,
    );
    if (!revision) {
      throw new Error("Marketing blog revision not found.");
    }
    if (revision.contentSha256 !== input.expectedContentSha256.trim().toLowerCase()) {
      throw new Error("Marketing blog revision content hash mismatch.");
    }
    const result = await new sql.Request(transaction)
      .input("revisionId", sql.UniqueIdentifier, input.revisionId)
      .input("articleId", sql.UniqueIdentifier, input.articleId)
      .input("expectedDigest", sql.Char(64), input.expectedContentSha256.trim().toLowerCase())
      .input("approverUserId", sql.UniqueIdentifier, input.approverUserId)
      .query(`
        UPDATE dbo.marketing_blog_article_revisions
        SET
          workflow_status = N'APPROVED',
          approved_by_user_id = @approverUserId,
          approved_at = SYSUTCDATETIME(),
          updated_at = SYSUTCDATETIME()
        WHERE id = @revisionId
          AND article_id = @articleId
          AND workflow_status = N'PENDING_REVIEW'
          AND content_sha256 = @expectedDigest
      `);
    if (result.rowsAffected[0] !== 1) {
      throw new Error("Marketing blog revision cannot be approved.");
    }
    const updated = await marketingBlogRevisionRepository.findById(input.revisionId, transaction);
    if (!updated) {
      throw new Error("Marketing blog revision not found after approval.");
    }
    return updated;
  },
};