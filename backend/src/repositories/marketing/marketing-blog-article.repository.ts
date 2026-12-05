import sql from "mssql";
import { randomUUID } from "node:crypto";
import { getPool } from "../../database/connection";
import type {
  MarketingBlogArticle,
  MarketingBlogPublicationStatus,
} from "../../types/marketing-blog";
import { normalizeMarketingBlogPagination } from "../../utils/marketing/marketing-blog-pagination";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): MarketingBlogArticle => ({
  id: String(row.id),
  slug: String(row.slug),
  publicationStatus: String(row.publication_status) as MarketingBlogPublicationStatus,
  publishedRevisionId: row.published_revision_id ? String(row.published_revision_id) : null,
  pendingRevisionId: row.pending_revision_id ? String(row.pending_revision_id) : null,
  publishedAt: row.published_at ? toIso(row.published_at as Date | string) : null,
  publishedContentAt: row.published_content_at
    ? toIso(row.published_content_at as Date | string)
    : null,
  unpublishedAt: row.unpublished_at ? toIso(row.unpublished_at as Date | string) : null,
  archivedAt: row.archived_at ? toIso(row.archived_at as Date | string) : null,
  slugLocked: Boolean(row.slug_locked),
  createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
  createdByCredentialId: row.created_by_credential_id ? String(row.created_by_credential_id) : null,
  createdByIntegrationIdentityId: row.created_by_integration_identity_id
    ? String(row.created_by_integration_identity_id)
    : null,
  createdAt: toIso(row.created_at as Date | string),
  updatedAt: toIso(row.updated_at as Date | string),
});

export type MarketingBlogArticleInsert = {
  id?: string;
  slug: string;
  createdByUserId?: string | null;
  createdByCredentialId?: string | null;
  createdByIntegrationIdentityId?: string | null;
};

export const marketingBlogArticleRepository = {
  mapRow,

  async insert(input: MarketingBlogArticleInsert, transaction?: sql.Transaction): Promise<MarketingBlogArticle> {
    const createdByUserId = input.createdByUserId ?? null;
    const createdByCredentialId = input.createdByCredentialId ?? null;
    const createdByIntegrationIdentityId = input.createdByIntegrationIdentityId ?? null;
    if ((createdByUserId && createdByCredentialId) || (!createdByUserId && !createdByCredentialId)) {
      throw new Error("Marketing blog article requires exactly one creator.");
    }
    if (createdByCredentialId && !createdByIntegrationIdentityId) {
      throw new Error("Marketing blog bot articles require integration identity.");
    }
    if (createdByUserId && createdByIntegrationIdentityId) {
      throw new Error("Marketing blog human articles cannot set integration identity.");
    }

    const id = input.id ?? randomUUID();
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    await request
      .input("id", sql.UniqueIdentifier, id)
      .input("slug", sql.NVarChar(120), input.slug)
      .input("createdByUserId", sql.UniqueIdentifier, createdByUserId)
      .input("createdByCredentialId", sql.UniqueIdentifier, createdByCredentialId)
      .input(
        "createdByIntegrationIdentityId",
        sql.UniqueIdentifier,
        createdByIntegrationIdentityId,
      )
      .query(`
        INSERT INTO dbo.marketing_blog_articles (
          id, slug, created_by_user_id, created_by_credential_id, created_by_integration_identity_id
        )
        VALUES (
          @id, @slug, @createdByUserId, @createdByCredentialId, @createdByIntegrationIdentityId
        )
      `);
    const created = await marketingBlogArticleRepository.findById(id, transaction);
    if (!created) {
      throw new Error("Marketing blog article insert returned no row.");
    }
    return created;
  },

  async findById(
    articleId: string,
    transaction?: sql.Transaction,
  ): Promise<MarketingBlogArticle | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request.input("articleId", sql.UniqueIdentifier, articleId).query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_articles
        WHERE id = @articleId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findByIdForUpdate(
    transaction: sql.Transaction,
    articleId: string,
  ): Promise<MarketingBlogArticle | null> {
    const result = await new sql.Request(transaction)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_articles WITH (UPDLOCK, ROWLOCK)
        WHERE id = @articleId
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async findBySlug(slug: string): Promise<MarketingBlogArticle | null> {
    const result = await getPool().request().input("slug", sql.NVarChar(120), slug).query(`
        SELECT TOP 1 *
        FROM dbo.marketing_blog_articles
        WHERE slug = @slug
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapRow(row) : null;
  },

  async list(options: {
    publicationStatus?: MarketingBlogPublicationStatus;
    slugPrefix?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: MarketingBlogArticle[]; total: number }> {
    const pool = getPool();
    const slugPrefix = options.slugPrefix?.trim() ? `${options.slugPrefix.trim()}%` : null;

    const countResult = await pool
      .request()
      .input("publicationStatus", sql.NVarChar(30), options.publicationStatus ?? null)
      .input("slugPrefix", sql.NVarChar(120), slugPrefix)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_articles
        WHERE (@publicationStatus IS NULL OR publication_status = @publicationStatus)
          AND (@slugPrefix IS NULL OR slug LIKE @slugPrefix)
      `);

    const total = Number(countResult.recordset[0]?.total ?? 0);
    const { limit, offset } = normalizeMarketingBlogPagination(options);

    const result = await pool
      .request()
      .input("publicationStatus", sql.NVarChar(30), options.publicationStatus ?? null)
      .input("slugPrefix", sql.NVarChar(120), slugPrefix)
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT *
        FROM dbo.marketing_blog_articles
        WHERE (@publicationStatus IS NULL OR publication_status = @publicationStatus)
          AND (@slugPrefix IS NULL OR slug LIKE @slugPrefix)
        ORDER BY updated_at DESC, created_at DESC, id ASC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    return {
      total,
      items: result.recordset.map((row) => mapRow(row as Record<string, unknown>)),
    };
  },

  async listForIntegrationIdentity(options: {
    integrationIdentityId: string;
    slugPrefix?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: MarketingBlogArticle[]; total: number }> {
    const pool = getPool();
    const slugPrefix = options.slugPrefix?.trim() ? `${options.slugPrefix.trim()}%` : null;

    const countResult = await pool
      .request()
      .input("integrationIdentityId", sql.UniqueIdentifier, options.integrationIdentityId)
      .input("slugPrefix", sql.NVarChar(120), slugPrefix)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_articles AS a
        WHERE (
            a.created_by_integration_identity_id = @integrationIdentityId
            AND (
              a.pending_revision_id IS NULL
              OR EXISTS (
                SELECT 1
                FROM dbo.marketing_blog_article_revisions AS r
                INNER JOIN dbo.marketing_blog_integration_credentials AS c
                  ON c.id = r.author_credential_id
                WHERE r.id = a.pending_revision_id
                  AND c.integration_identity_id = @integrationIdentityId
              )
            )
          )
          AND (@slugPrefix IS NULL OR a.slug LIKE @slugPrefix)
      `);

    const total = Number(countResult.recordset[0]?.total ?? 0);
    const { limit, offset } = normalizeMarketingBlogPagination(options);

    const result = await pool
      .request()
      .input("integrationIdentityId", sql.UniqueIdentifier, options.integrationIdentityId)
      .input("slugPrefix", sql.NVarChar(120), slugPrefix)
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT a.*
        FROM dbo.marketing_blog_articles AS a
        WHERE (
            a.created_by_integration_identity_id = @integrationIdentityId
            AND (
              a.pending_revision_id IS NULL
              OR EXISTS (
                SELECT 1
                FROM dbo.marketing_blog_article_revisions AS r
                INNER JOIN dbo.marketing_blog_integration_credentials AS c
                  ON c.id = r.author_credential_id
                WHERE r.id = a.pending_revision_id
                  AND c.integration_identity_id = @integrationIdentityId
              )
            )
          )
          AND (@slugPrefix IS NULL OR a.slug LIKE @slugPrefix)
        ORDER BY a.updated_at DESC, a.created_at DESC, a.id ASC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    return {
      total,
      items: result.recordset.map((row) => mapRow(row as Record<string, unknown>)),
    };
  },

  async setPendingRevision(
    transaction: sql.Transaction,
    articleId: string,
    pendingRevisionId: string | null,
  ): Promise<void> {
    await new sql.Request(transaction)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("pendingRevisionId", sql.UniqueIdentifier, pendingRevisionId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET pending_revision_id = @pendingRevisionId, updated_at = SYSUTCDATETIME()
        WHERE id = @articleId
      `);
  },

  async applyPublishedRevision(
    transaction: sql.Transaction,
    input: {
      articleId: string;
      publishedRevisionId: string;
    },
  ): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("articleId", sql.UniqueIdentifier, input.articleId)
      .input("publishedRevisionId", sql.UniqueIdentifier, input.publishedRevisionId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET
          publication_status = N'PUBLISHED',
          published_revision_id = @publishedRevisionId,
          pending_revision_id = NULL,
          published_at = COALESCE(published_at, SYSUTCDATETIME()),
          published_content_at = SYSUTCDATETIME(),
          updated_at = SYSUTCDATETIME()
        WHERE id = @articleId
          AND publication_status <> N'ARCHIVED'
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async unpublish(transaction: sql.Transaction, articleId: string): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET
          publication_status = N'UNPUBLISHED',
          unpublished_at = SYSUTCDATETIME(),
          updated_at = SYSUTCDATETIME()
        WHERE id = @articleId
          AND publication_status = N'PUBLISHED'
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },

  async archive(transaction: sql.Transaction, articleId: string): Promise<boolean> {
    const result = await new sql.Request(transaction)
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        UPDATE dbo.marketing_blog_articles
        SET
          publication_status = N'ARCHIVED',
          archived_at = SYSUTCDATETIME(),
          updated_at = SYSUTCDATETIME()
        WHERE id = @articleId
          AND publication_status IN (N'PUBLISHED', N'UNPUBLISHED', N'DRAFT')
      `);
    return (result.rowsAffected[0] ?? 0) === 1;
  },
};