import sql from "mssql";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { marketingBlogActionLogRepository } from "../../repositories/marketing/marketing-blog-action-log.repository";
import { marketingBlogArticleRepository } from "../../repositories/marketing/marketing-blog-article.repository";
import {
  marketingBlogRevisionRepository,
  type MarketingBlogRevisionContentInput,
} from "../../repositories/marketing/marketing-blog-revision.repository";
import type { MarketingBlogArticle, MarketingBlogRevision } from "../../types/marketing-blog";
import type { MarketingBlogActor, MarketingBlogHumanActor } from "../../types/marketing-blog-actor";
import {
  marketingBlogActorToAuthorFields,
  marketingBlogActorToAuditFields,
  marketingBlogActorToCreatorFields,
} from "../../utils/marketing/marketing-blog-actor-audit";
import {
  marketingBlogIdempotencyRepository,
  type MarketingBlogDraftCreateIdempotencyRecord,
} from "../../repositories/marketing/marketing-blog-idempotency.repository";
import { computeMarketingBlogDraftCreateDigest } from "../../utils/marketing/marketing-blog-draft-create-digest";
import {
  MarketingBlogIdempotentReplaySignal,
  isMarketingBlogIdempotentReplaySignal,
} from "../../utils/marketing/marketing-blog-idempotent-replay";
import { marketingBlogAuthzService } from "./marketing-blog-authz.service";
import {
  assertMarketingBlogArticleAllowsEditorial,
  assertMarketingBlogAllowsNewDraftAfterLive,
  assertMarketingBlogPendingRevision,
  assertMarketingBlogPublicationStatusTransition,
  assertMarketingBlogRevisionDigest,
  assertMarketingBlogRevisionScopedAuditAction,
  assertMarketingBlogDraftUpdatable,
  assertMarketingBlogWorkflowTransition,
} from "../../utils/marketing/marketing-blog-workflow";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";
import { rollbackTransactionSafely } from "../../utils/sql-transaction";
import { marketingBlogMediaService } from "./marketing-blog-media.service";

export type { MarketingBlogActor, MarketingBlogHumanActor } from "../../types/marketing-blog-actor";

const runInTransaction = async <T>(
  operation: string,
  work: (transaction: sql.Transaction) => Promise<T>,
): Promise<T> => {
  const pool = getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const result = await work(transaction);
    await transaction.commit();
    return result;
  } catch (error) {
    return rollbackTransactionSafely(transaction, { operation }, error);
  }
};

const mapRepoError = (error: unknown): never => {
  if (error instanceof AppError) {
    throw error;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("content hash mismatch") || message.includes("STALE")) {
    throw new AppError(409, "MARKETING_BLOG_STALE_REVISION", message);
  }
  if (message.includes("cannot be edited") || message.includes("cannot be approved")) {
    throw new AppError(409, "MARKETING_BLOG_INVALID_TRANSITION", message);
  }
  if (message.includes("not found")) {
    throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", message);
  }
  throw error instanceof Error ? error : new Error(message);
};

const insertAudit = async (
  transaction: sql.Transaction,
  input: {
    articleId: string;
    revisionId?: string | null;
    action: string;
    actor: MarketingBlogActor;
  },
): Promise<void> => {
  const auditActor = marketingBlogActorToAuditFields(input.actor);
  assertMarketingBlogRevisionScopedAuditAction({
    action: input.action,
    revisionId: input.revisionId ?? null,
  });
  await marketingBlogActionLogRepository.insert(
    {
      articleId: input.articleId,
      revisionId: input.revisionId ?? null,
      action: input.action,
      actorUserId: auditActor.actorUserId,
      actorCredentialId: auditActor.actorCredentialId,
      result: "SUCCESS",
    },
    transaction,
  );
};

const assertHumanActor = (actor: MarketingBlogActor): MarketingBlogHumanActor => {
  if (actor.kind !== "user") {
    throw new AppError(403, "FORBIDDEN", "Solo usuarios humanos pueden realizar esta operación.");
  }
  return actor;
};

const lockInspectableRevision = async (
  transaction: sql.Transaction,
  articleId: string,
  revisionId: string,
  expectedContentSha256: string,
): Promise<{ article: MarketingBlogArticle; revision: MarketingBlogRevision }> => {
  const article = await marketingBlogArticleRepository.findByIdForUpdate(transaction, articleId);
  if (!article) {
    throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
  }
  assertMarketingBlogArticleAllowsEditorial(article);
  const revision = await marketingBlogRevisionRepository.findByIdForUpdate(
    transaction,
    articleId,
    revisionId,
  );
  if (!revision) {
    throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Revisión no encontrada.");
  }
  assertMarketingBlogPendingRevision(article, revisionId);
  assertMarketingBlogRevisionDigest(revision, expectedContentSha256);
  return { article, revision };
};

const publishApprovedRevisionInTransaction = async (
  transaction: sql.Transaction,
  input: {
    article: MarketingBlogArticle;
    revision: MarketingBlogRevision;
    approver: MarketingBlogHumanActor;
  },
): Promise<MarketingBlogArticle> => {
  const { article, revision, approver } = input;
  if (revision.workflowStatus !== "APPROVED") {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      "Solo se puede publicar una revisión aprobada.",
    );
  }
  await marketingBlogMediaService.assertHeroObjectReadyForPublication({
    articleId: article.id,
    heroImageObjectKey: revision.heroImageObjectKey,
  });
  if (article.publishedRevisionId === revision.id && article.publicationStatus === "PUBLISHED") {
    throw new AppError(
      409,
      "MARKETING_BLOG_OBSOLETE_REVISION",
      "La revisión ya está publicada.",
    );
  }
  const applied = await marketingBlogArticleRepository.applyPublishedRevision(transaction, {
    articleId: article.id,
    publishedRevisionId: revision.id,
  });
  if (!applied) {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      "No se pudo publicar la revisión en el estado actual del artículo.",
    );
  }
  await insertAudit(transaction, {
    articleId: article.id,
    revisionId: revision.id,
    action: "ARTICLE_PUBLISHED",
    actor: approver,
  });
  const published = await marketingBlogArticleRepository.findById(article.id, transaction);
  if (!published) {
    throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
  }
  return published;
};

const loadIdempotentDraftCreate = async (
  record: MarketingBlogDraftCreateIdempotencyRecord,
  requestDigest: string,
): Promise<{ article: MarketingBlogArticle; revision: MarketingBlogRevision }> => {
  if (record.requestDigest !== requestDigest) {
    throw new AppError(
      409,
      "MARKETING_BLOG_IDEMPOTENCY_CONFLICT",
      "La clave de idempotencia ya se usó con otro payload.",
    );
  }
  const article = await marketingBlogArticleRepository.findById(record.articleId);
  const revision = await marketingBlogRevisionRepository.findById(record.revisionId);
  if (!article || !revision || revision.articleId !== article.id) {
    throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Borrador idempotente no encontrado.");
  }
  return { article, revision };
};

export const marketingBlogPublicationService = {
  async createDraftArticle(input: {
    slug: string;
    content: MarketingBlogRevisionContentInput;
    actor: MarketingBlogActor;
    idempotencyKey?: string;
  }): Promise<{ article: MarketingBlogArticle; revision: MarketingBlogRevision }> {
  const requestDigest = computeMarketingBlogDraftCreateDigest(input.slug, input.content);
  const idempotencyKey = input.idempotencyKey?.trim();

  if (idempotencyKey) {
    const existing = await marketingBlogIdempotencyRepository.findDraftCreateRecord({
      idempotencyKey,
      actor: input.actor,
    });
    if (existing) {
      return loadIdempotentDraftCreate(existing, requestDigest);
    }
  }

  if (input.content.heroImageObjectKey?.trim() || input.content.bodyMarkdown.includes("/marketing-blog/")) {
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      "Subí las imágenes después de crear el borrador del artículo.",
    );
  }

    const createInTransaction = async () =>
      runInTransaction("marketing-blog-create-draft", async (transaction) => {
      if (idempotencyKey) {
        const existingInTx = await marketingBlogIdempotencyRepository.findDraftCreateRecord(
          { idempotencyKey, actor: input.actor },
          transaction,
        );
        if (existingInTx) {
          throw new MarketingBlogIdempotentReplaySignal();
        }
      }

      try {
        const creator = marketingBlogActorToCreatorFields(input.actor);
        const author = marketingBlogActorToAuthorFields(input.actor);
        const article = await marketingBlogArticleRepository.insert(
          {
            slug: input.slug,
            createdByUserId: creator.createdByUserId,
            createdByCredentialId: creator.createdByCredentialId,
            createdByIntegrationIdentityId: creator.createdByIntegrationIdentityId,
          },
          transaction,
        );
        const revision = await marketingBlogRevisionRepository.createWithNextNumberInTransaction(
          transaction,
          {
            articleId: article.id,
            content: input.content,
            authorUserId: author.authorUserId,
            authorCredentialId: author.authorCredentialId,
            workflowStatus: "DRAFT",
          },
        );
        await marketingBlogArticleRepository.setPendingRevision(transaction, article.id, revision.id);
        const articleWithPending = await marketingBlogArticleRepository.findById(
          article.id,
          transaction,
        );
        if (!articleWithPending) {
          throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
        }
        if (idempotencyKey) {
          const recordResult = await marketingBlogIdempotencyRepository.recordDraftCreate(
            transaction,
            {
              idempotencyKey,
              actor: input.actor,
              articleId: article.id,
              revisionId: revision.id,
              requestDigest,
            },
          );
          if (recordResult === "duplicate") {
            throw new MarketingBlogIdempotentReplaySignal();
          }
        }
        await insertAudit(transaction, {
          articleId: article.id,
          revisionId: revision.id,
          action: "ARTICLE_DRAFT_CREATED",
          actor: input.actor,
        });
        return { article: articleWithPending, revision };
      } catch (error) {
        if (
          idempotencyKey &&
          (isMarketingBlogIdempotentReplaySignal(error) || isDuplicateKeyError(error))
        ) {
          throw new MarketingBlogIdempotentReplaySignal();
        }
        throw error;
      }
    });

    try {
      return await createInTransaction();
    } catch (error) {
      if (isMarketingBlogIdempotentReplaySignal(error) && idempotencyKey) {
        const raced = await marketingBlogIdempotencyRepository.findDraftCreateRecord({
          idempotencyKey,
          actor: input.actor,
        });
        if (raced) {
          return loadIdempotentDraftCreate(raced, requestDigest);
        }
      }
      return mapRepoError(error);
    }
  },

  async updateDraft(input: {
    revisionId: string;
    content: MarketingBlogRevisionContentInput;
    expectedContentSha256: string;
    actor: MarketingBlogActor;
    transaction?: sql.Transaction;
  }): Promise<MarketingBlogRevision> {
    const apply = async (transaction: sql.Transaction) => {
      const revisionPeek = await marketingBlogRevisionRepository.findById(
        input.revisionId,
        transaction,
      );
      if (!revisionPeek) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Revisión no encontrada.");
      }
      const article = await marketingBlogArticleRepository.findByIdForUpdate(
        transaction,
        revisionPeek.articleId,
      );
      if (!article) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      assertMarketingBlogArticleAllowsEditorial(article);
      assertMarketingBlogPendingRevision(article, input.revisionId);
      assertMarketingBlogDraftUpdatable(revisionPeek.workflowStatus);
      await marketingBlogAuthzService.assertCanMutatePendingRevision(
        input.actor,
        article,
        revisionPeek,
      );
      marketingBlogMediaService.assertHeroObjectKeyScope(article.id, input.content.heroImageObjectKey);
      await marketingBlogMediaService.assertDraftHeroObjectReferenced({
        articleId: article.id,
        heroImageObjectKey: input.content.heroImageObjectKey,
      });

      const revision = await marketingBlogRevisionRepository.updatePrivateRevisionInTransaction(
        transaction,
        {
          revisionId: input.revisionId,
          content: input.content,
          expectedContentSha256: input.expectedContentSha256,
        },
      );
      await insertAudit(transaction, {
        articleId: revision.articleId,
        revisionId: revision.id,
        action: "REVISION_DRAFT_UPDATED",
        actor: input.actor,
      });
      return revision;
    };

    if (input.transaction) {
      return apply(input.transaction).catch(mapRepoError);
    }
    return runInTransaction("marketing-blog-update-draft", apply).catch(mapRepoError);
  },

  async startNewDraftAfterPublished(input: {
    articleId: string;
    content: MarketingBlogRevisionContentInput;
    actor: MarketingBlogActor;
  }): Promise<MarketingBlogRevision> {
    return runInTransaction("marketing-blog-start-draft-after-live", async (transaction) => {
      const article = await marketingBlogArticleRepository.findByIdForUpdate(
        transaction,
        input.articleId,
      );
      if (!article) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      assertMarketingBlogAllowsNewDraftAfterLive(article);
      marketingBlogMediaService.assertHeroObjectKeyScope(article.id, input.content.heroImageObjectKey);
      await marketingBlogMediaService.assertDraftHeroObjectReferenced({
        articleId: article.id,
        heroImageObjectKey: input.content.heroImageObjectKey,
      });
      const author = marketingBlogActorToAuthorFields(input.actor);
      const revision = await marketingBlogRevisionRepository.createWithNextNumberInTransaction(
        transaction,
        {
          articleId: article.id,
          content: input.content,
          authorUserId: author.authorUserId,
          authorCredentialId: author.authorCredentialId,
          workflowStatus: "DRAFT",
        },
      );
      await marketingBlogArticleRepository.setPendingRevision(transaction, article.id, revision.id);
      await insertAudit(transaction, {
        articleId: article.id,
        revisionId: revision.id,
        action: "REVISION_DRAFT_STARTED",
        actor: input.actor,
      });
      return revision;
    }).catch(mapRepoError);
  },

  async submitForReview(input: {
    articleId: string;
    revisionId: string;
    expectedContentSha256: string;
    actor: MarketingBlogActor;
  }): Promise<MarketingBlogRevision> {
    return runInTransaction("marketing-blog-submit-review", async (transaction) => {
      const { article, revision } = await lockInspectableRevision(
        transaction,
        input.articleId,
        input.revisionId,
        input.expectedContentSha256,
      );
      await marketingBlogAuthzService.assertCanMutatePendingRevision(
        input.actor,
        article,
        revision,
      );
      assertMarketingBlogWorkflowTransition(
        revision.workflowStatus,
        ["DRAFT", "CHANGES_REQUESTED"],
        "PENDING_REVIEW",
      );
      const updated = await marketingBlogRevisionRepository.submitForReviewInTransaction(transaction, {
        articleId: input.articleId,
        revisionId: input.revisionId,
      });
      await insertAudit(transaction, {
        articleId: input.articleId,
        revisionId: input.revisionId,
        action: "REVISION_SUBMITTED",
        actor: input.actor,
      });
      return updated;
    }).catch(mapRepoError);
  },

  async requestChanges(input: {
    articleId: string;
    revisionId: string;
    expectedContentSha256: string;
    reviewer: MarketingBlogActor;
    note: string;
  }): Promise<MarketingBlogRevision> {
    return runInTransaction("marketing-blog-request-changes", async (transaction) => {
      const reviewer = assertHumanActor(input.reviewer);
      const { revision } = await lockInspectableRevision(
        transaction,
        input.articleId,
        input.revisionId,
        input.expectedContentSha256,
      );
      assertMarketingBlogWorkflowTransition(revision.workflowStatus, ["PENDING_REVIEW"], "CHANGES_REQUESTED");
      const updated = await marketingBlogRevisionRepository.requestChangesInTransaction(
        transaction,
        {
          articleId: input.articleId,
          revisionId: input.revisionId,
          reviewerUserId: reviewer.userId,
          note: input.note,
        },
      );
      await insertAudit(transaction, {
        articleId: input.articleId,
        revisionId: input.revisionId,
        action: "REVISION_CHANGES_REQUESTED",
        actor: reviewer,
      });
      return updated;
    }).catch(mapRepoError);
  },

  async approveAndPublishRevision(input: {
    articleId: string;
    revisionId: string;
    expectedContentSha256: string;
    approver: MarketingBlogHumanActor;
  }): Promise<MarketingBlogArticle> {
    return runInTransaction("marketing-blog-approve-and-publish", async (transaction) => {
      const { article, revision } = await lockInspectableRevision(
        transaction,
        input.articleId,
        input.revisionId,
        input.expectedContentSha256,
      );
      let approvedRevision = revision;
      if (revision.workflowStatus === "PENDING_REVIEW") {
        assertMarketingBlogWorkflowTransition(
          revision.workflowStatus,
          ["PENDING_REVIEW"],
          "APPROVED",
        );
        approvedRevision = await marketingBlogRevisionRepository.markApprovedInTransaction(
          transaction,
          {
            articleId: input.articleId,
            revisionId: input.revisionId,
            expectedContentSha256: input.expectedContentSha256,
            approverUserId: input.approver.userId,
          },
        );
        await insertAudit(transaction, {
          articleId: input.articleId,
          revisionId: input.revisionId,
          action: "REVISION_APPROVED",
          actor: input.approver,
        });
      } else {
        assertMarketingBlogWorkflowTransition(revision.workflowStatus, ["APPROVED"], "APPROVED");
      }
      return publishApprovedRevisionInTransaction(transaction, {
        article,
        revision: approvedRevision,
        approver: input.approver,
      });
    }).catch(mapRepoError);
  },

  async unpublishArticle(input: {
    articleId: string;
    actor: MarketingBlogActor;
  }): Promise<MarketingBlogArticle> {
    return runInTransaction("marketing-blog-unpublish", async (transaction) => {
      const actor = assertHumanActor(input.actor);
      const article = await marketingBlogArticleRepository.findByIdForUpdate(
        transaction,
        input.articleId,
      );
      if (!article) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      assertMarketingBlogPublicationStatusTransition(
        article.publicationStatus,
        ["PUBLISHED"],
        "UNPUBLISHED",
      );
      const applied = await marketingBlogArticleRepository.unpublish(transaction, article.id);
      if (!applied) {
        throw new AppError(
          409,
          "MARKETING_BLOG_INVALID_TRANSITION",
          "Solo se pueden despublicar artículos publicados.",
        );
      }
      await insertAudit(transaction, {
        articleId: article.id,
        action: "ARTICLE_UNPUBLISHED",
        actor,
      });
      const updated = await marketingBlogArticleRepository.findById(article.id, transaction);
      if (!updated) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      return updated;
    }).catch(mapRepoError);
  },

  async archiveArticle(input: {
    articleId: string;
    actor: MarketingBlogActor;
  }): Promise<MarketingBlogArticle> {
    return runInTransaction("marketing-blog-archive", async (transaction) => {
      const actor = assertHumanActor(input.actor);
      const article = await marketingBlogArticleRepository.findByIdForUpdate(
        transaction,
        input.articleId,
      );
      if (!article) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      if (article.publicationStatus === "ARCHIVED") {
        throw new AppError(
          409,
          "MARKETING_BLOG_INVALID_TRANSITION",
          "El artículo ya está archivado.",
        );
      }
      const applied = await marketingBlogArticleRepository.archive(transaction, article.id);
      if (!applied) {
        throw new AppError(
          409,
          "MARKETING_BLOG_INVALID_TRANSITION",
          "No se puede archivar el artículo en su estado actual.",
        );
      }
      await insertAudit(transaction, {
        articleId: article.id,
        action: "ARTICLE_ARCHIVED",
        actor,
      });
      const updated = await marketingBlogArticleRepository.findById(article.id, transaction);
      if (!updated) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      return updated;
    }).catch(mapRepoError);
  },
};