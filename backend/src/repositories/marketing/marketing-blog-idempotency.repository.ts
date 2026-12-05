import sql from "mssql";
import { getPool } from "../../database/connection";
import type { MarketingBlogActor } from "../../types/marketing-blog-actor";
import { marketingBlogActorToAuditFields } from "../../utils/marketing/marketing-blog-actor-audit";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";

export const MARKETING_BLOG_IDEMPOTENCY_SCOPE_DRAFT_CREATE = "draft_create";

export type MarketingBlogDraftCreateIdempotencyRecord = {
  articleId: string;
  revisionId: string;
  requestDigest: string;
};

const resolveIdempotencyActorScope = (
  actor: MarketingBlogActor,
): {
  actorUserId: string | null;
  actorCredentialId: string | null;
  actorIntegrationIdentityId: string | null;
} => {
  const fields = marketingBlogActorToAuditFields(actor);
  if (actor.kind === "credential") {
    return {
      actorUserId: null,
      actorCredentialId: fields.actorCredentialId,
      actorIntegrationIdentityId: actor.integrationIdentityId,
    };
  }
  return {
    actorUserId: fields.actorUserId,
    actorCredentialId: null,
    actorIntegrationIdentityId: null,
  };
};

const findDraftCreateRequest = (
  transaction: sql.Transaction | undefined,
  input: { idempotencyKey: string; actor: MarketingBlogActor },
): sql.Request => {
  const scope = resolveIdempotencyActorScope(input.actor);
  const request = transaction ? new sql.Request(transaction) : getPool().request();
  return request
    .input("scope", sql.NVarChar(40), MARKETING_BLOG_IDEMPOTENCY_SCOPE_DRAFT_CREATE)
    .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey.trim())
    .input("actorUserId", sql.UniqueIdentifier, scope.actorUserId)
    .input("actorIntegrationIdentityId", sql.UniqueIdentifier, scope.actorIntegrationIdentityId);
};

const mapRecord = (row: Record<string, unknown>): MarketingBlogDraftCreateIdempotencyRecord => ({
  articleId: String(row.article_id),
  revisionId: String(row.revision_id),
  requestDigest: String(row.request_digest),
});

export const marketingBlogIdempotencyRepository = {
  async findDraftCreateRecord(
    input: { idempotencyKey: string; actor: MarketingBlogActor },
    transaction?: sql.Transaction,
  ): Promise<MarketingBlogDraftCreateIdempotencyRecord | null> {
    const result = await findDraftCreateRequest(transaction, input).query(`
        SELECT TOP 1 article_id, revision_id, request_digest
        FROM dbo.marketing_blog_idempotency_keys
        WHERE scope = @scope
          AND idempotency_key = @idempotencyKey
          AND (
            (@actorUserId IS NOT NULL AND actor_user_id = @actorUserId)
            OR (
              @actorIntegrationIdentityId IS NOT NULL
              AND actor_integration_identity_id = @actorIntegrationIdentityId
            )
          )
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row?.revision_id || !row.request_digest) {
      return null;
    }
    return mapRecord(row);
  },

  async recordDraftCreate(
    transaction: sql.Transaction,
    input: {
      idempotencyKey: string;
      actor: MarketingBlogActor;
      articleId: string;
      revisionId: string;
      requestDigest: string;
    },
  ): Promise<"inserted" | "duplicate"> {
    const scope = resolveIdempotencyActorScope(input.actor);
    try {
      await new sql.Request(transaction)
        .input("scope", sql.NVarChar(40), MARKETING_BLOG_IDEMPOTENCY_SCOPE_DRAFT_CREATE)
        .input("idempotencyKey", sql.NVarChar(128), input.idempotencyKey.trim())
        .input("articleId", sql.UniqueIdentifier, input.articleId)
        .input("revisionId", sql.UniqueIdentifier, input.revisionId)
        .input("requestDigest", sql.Char(64), input.requestDigest)
        .input("actorUserId", sql.UniqueIdentifier, scope.actorUserId)
        .input("actorCredentialId", sql.UniqueIdentifier, scope.actorCredentialId)
        .input("actorIntegrationIdentityId", sql.UniqueIdentifier, scope.actorIntegrationIdentityId)
        .query(`
          INSERT INTO dbo.marketing_blog_idempotency_keys (
            scope, idempotency_key, actor_user_id, actor_credential_id,
            actor_integration_identity_id, article_id, revision_id, request_digest
          )
          VALUES (
            @scope, @idempotencyKey, @actorUserId, @actorCredentialId,
            @actorIntegrationIdentityId, @articleId, @revisionId, @requestDigest
          )
        `);
      return "inserted";
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return "duplicate";
      }
      throw error;
    }
  },
};