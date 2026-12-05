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
import { rollbackTransactionSafely } from "../../utils/sql-transaction";

export type MarketingBlogActor = {
  userId: string;
};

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
    actorUserId: string;
  },
): Promise<void> => {
  assertMarketingBlogRevisionScopedAuditAction(input);
  await marketingBlogActionLogRepository.insert(
    {
      articleId: input.articleId,
      revisionId: input.revisionId ?? null,
      action: input.action,
      actorUserId: input.actorUserId,
      result: "SUCCESS",
    },
    transaction,
  );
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
    approverUserId: string;
  },
): Promise<MarketingBlogArticle> => {
  const { article, revision, approverUserId } = input;
  if (revision.workflowStatus !== "APPROVED") {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      "Solo se puede publicar una revisión aprobada.",
    );
  }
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
    actorUserId: approverUserId,
  });
  const published = await marketingBlogArticleRepository.findById(article.id, transaction);
  if (!published) {
    throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
  }
  return published;
};

export const marketingBlogPublicationService = {
  async createDraftArticle(input: {
    slug: string;
    content: MarketingBlogRevisionContentInput;
    actor: MarketingBlogActor;
  }): Promise<{ article: MarketingBlogArticle; revision: MarketingBlogRevision }> {
    return runInTransaction("marketing-blog-create-draft", async (transaction) => {
      const article = await marketingBlogArticleRepository.insert(
        {
          slug: input.slug,
          createdByUserId: input.actor.userId,
        },
        transaction,
      );
      const revision = await marketingBlogRevisionRepository.createWithNextNumberInTransaction(
        transaction,
        {
          articleId: article.id,
          content: input.content,
          authorUserId: input.actor.userId,
          workflowStatus: "DRAFT",
        },
      );
      await marketingBlogArticleRepository.setPendingRevision(transaction, article.id, revision.id);
      await insertAudit(transaction, {
        articleId: article.id,
        revisionId: revision.id,
        action: "ARTICLE_DRAFT_CREATED",
        actorUserId: input.actor.userId,
      });
      const hydrated = await marketingBlogArticleRepository.findById(article.id, transaction);
      return { article: hydrated ?? article, revision };
    }).catch(mapRepoError);
  },

  async updateDraft(input: {
    revisionId: string;
    content: MarketingBlogRevisionContentInput;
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

      const revision = await marketingBlogRevisionRepository.updatePrivateRevisionInTransaction(
        transaction,
        {
          revisionId: input.revisionId,
          content: input.content,
        },
      );
      await insertAudit(transaction, {
        articleId: revision.articleId,
        revisionId: revision.id,
        action: "REVISION_DRAFT_UPDATED",
        actorUserId: input.actor.userId,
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
      const revision = await marketingBlogRevisionRepository.createWithNextNumberInTransaction(
        transaction,
        {
          articleId: article.id,
          content: input.content,
          authorUserId: input.actor.userId,
          workflowStatus: "DRAFT",
        },
      );
      await marketingBlogArticleRepository.setPendingRevision(transaction, article.id, revision.id);
      await insertAudit(transaction, {
        articleId: article.id,
        revisionId: revision.id,
        action: "REVISION_DRAFT_STARTED",
        actorUserId: input.actor.userId,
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
      const { revision } = await lockInspectableRevision(
        transaction,
        input.articleId,
        input.revisionId,
        input.expectedContentSha256,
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
        actorUserId: input.actor.userId,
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
          reviewerUserId: input.reviewer.userId,
          note: input.note,
        },
      );
      await insertAudit(transaction, {
        articleId: input.articleId,
        revisionId: input.revisionId,
        action: "REVISION_CHANGES_REQUESTED",
        actorUserId: input.reviewer.userId,
      });
      return updated;
    }).catch(mapRepoError);
  },

  async approveRevision(input: {
    articleId: string;
    revisionId: string;
    expectedContentSha256: string;
    approver: MarketingBlogActor;
  }): Promise<MarketingBlogRevision> {
    return runInTransaction("marketing-blog-approve-revision", async (transaction) => {
      const { revision } = await lockInspectableRevision(
        transaction,
        input.articleId,
        input.revisionId,
        input.expectedContentSha256,
      );
      assertMarketingBlogWorkflowTransition(revision.workflowStatus, ["PENDING_REVIEW"], "APPROVED");
      const updated = await marketingBlogRevisionRepository.markApprovedInTransaction(transaction, {
        articleId: input.articleId,
        revisionId: input.revisionId,
        expectedContentSha256: input.expectedContentSha256,
        approverUserId: input.approver.userId,
      });
      await insertAudit(transaction, {
        articleId: input.articleId,
        revisionId: input.revisionId,
        action: "REVISION_APPROVED",
        actorUserId: input.approver.userId,
      });
      return updated;
    }).catch(mapRepoError);
  },

  async publishRevision(input: {
    articleId: string;
    revisionId: string;
    expectedContentSha256: string;
    approver: MarketingBlogActor;
  }): Promise<MarketingBlogArticle> {
    return runInTransaction("marketing-blog-publish-revision", async (transaction) => {
      const { article, revision } = await lockInspectableRevision(
        transaction,
        input.articleId,
        input.revisionId,
        input.expectedContentSha256,
      );
      return publishApprovedRevisionInTransaction(transaction, {
        article,
        revision,
        approverUserId: input.approver.userId,
      });
    }).catch(mapRepoError);
  },

  async approveAndPublishRevision(input: {
    articleId: string;
    revisionId: string;
    expectedContentSha256: string;
    approver: MarketingBlogActor;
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
          actorUserId: input.approver.userId,
        });
      } else {
        assertMarketingBlogWorkflowTransition(revision.workflowStatus, ["APPROVED"], "APPROVED");
      }
      return publishApprovedRevisionInTransaction(transaction, {
        article,
        revision: approvedRevision,
        approverUserId: input.approver.userId,
      });
    }).catch(mapRepoError);
  },

  async unpublishArticle(input: {
    articleId: string;
    actor: MarketingBlogActor;
  }): Promise<MarketingBlogArticle> {
    return runInTransaction("marketing-blog-unpublish", async (transaction) => {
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
      await marketingBlogActionLogRepository.insert(
        {
          articleId: article.id,
          action: "ARTICLE_UNPUBLISHED",
          actorUserId: input.actor.userId,
          result: "SUCCESS",
        },
        transaction,
      );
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
      await marketingBlogActionLogRepository.insert(
        {
          articleId: article.id,
          action: "ARTICLE_ARCHIVED",
          actorUserId: input.actor.userId,
          result: "SUCCESS",
        },
        transaction,
      );
      const updated = await marketingBlogArticleRepository.findById(article.id, transaction);
      if (!updated) {
        throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
      }
      return updated;
    }).catch(mapRepoError);
  },
};