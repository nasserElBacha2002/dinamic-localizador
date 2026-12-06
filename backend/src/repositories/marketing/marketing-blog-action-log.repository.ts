import sql from "mssql";
import { getPool } from "../../database/connection";
import type {
  MarketingBlogActionLog,
  MarketingBlogActionLogResult,
} from "../../types/marketing-blog";
import { normalizeMarketingBlogPagination } from "../../utils/marketing/marketing-blog-pagination";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapRow = (row: Record<string, unknown>): MarketingBlogActionLog => ({
  id: String(row.id),
  articleId: String(row.article_id),
  revisionId: row.revision_id ? String(row.revision_id) : null,
  action: String(row.action),
  result: String(row.result) as MarketingBlogActionLogResult,
  actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
  actorCredentialId: row.actor_credential_id ? String(row.actor_credential_id) : null,
  createdAt: toIso(row.created_at as Date | string),
});

export type MarketingBlogActionLogInsert = {
  articleId: string;
  revisionId?: string | null;
  action: string;
  result?: MarketingBlogActionLogResult;
  actorUserId?: string | null;
  actorCredentialId?: string | null;
};

export const marketingBlogActionLogRepository = {
  async insert(input: MarketingBlogActionLogInsert, transaction?: sql.Transaction): Promise<void> {
    const actorUserId = input.actorUserId ?? null;
    const actorCredentialId = input.actorCredentialId ?? null;
    if ((actorUserId && actorCredentialId) || (!actorUserId && !actorCredentialId)) {
      throw new Error("Marketing blog action log requires exactly one actor.");
    }

    const request = transaction ? new sql.Request(transaction) : getPool().request();
    await request
      .input("articleId", sql.UniqueIdentifier, input.articleId)
      .input("revisionId", sql.UniqueIdentifier, input.revisionId ?? null)
      .input("action", sql.NVarChar(80), input.action)
      .input("result", sql.NVarChar(40), input.result ?? "SUCCESS")
      .input("actorUserId", sql.UniqueIdentifier, actorUserId)
      .input("actorCredentialId", sql.UniqueIdentifier, actorCredentialId)
      .query(`
        INSERT INTO dbo.marketing_blog_action_logs (
          article_id, revision_id, action, result, actor_user_id, actor_credential_id
        )
        VALUES (@articleId, @revisionId, @action, @result, @actorUserId, @actorCredentialId)
      `);
  },

  async listByArticle(
    articleId: string,
    options: { limit: number; offset: number },
  ): Promise<{ items: MarketingBlogActionLog[]; total: number }> {
    const pool = getPool();
    const countResult = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .query(`
        SELECT COUNT(1) AS total
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId
      `);

    const total = Number(countResult.recordset[0]?.total ?? 0);
    const { limit, offset } = normalizeMarketingBlogPagination(options);

    const result = await pool
      .request()
      .input("articleId", sql.UniqueIdentifier, articleId)
      .input("limit", sql.Int, limit)
      .input("offset", sql.Int, offset)
      .query(`
        SELECT *
        FROM dbo.marketing_blog_action_logs
        WHERE article_id = @articleId
        ORDER BY created_at DESC, id ASC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    return {
      total,
      items: result.recordset.map((row) => mapRow(row as Record<string, unknown>)),
    };
  },
};