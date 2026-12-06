import { AppError } from "../../errors/app-error";
import type {
  MarketingBlogArticle,
  MarketingBlogPublicationStatus,
  MarketingBlogRevision,
  MarketingBlogWorkflowStatus,
} from "../../types/marketing-blog";

/** Audit actions that must reference a persisted revision row (traceability, F30). */
export const MARKETING_BLOG_REVISION_SCOPED_AUDIT_ACTIONS = new Set([
  "ARTICLE_DRAFT_CREATED",
  "REVISION_DRAFT_STARTED",
  "REVISION_DRAFT_UPDATED",
  "REVISION_SUBMITTED",
  "REVISION_CHANGES_REQUESTED",
  "REVISION_APPROVED",
  "ARTICLE_PUBLISHED",
]);

export const assertMarketingBlogRevisionScopedAuditAction = (input: {
  action: string;
  revisionId?: string | null;
}): void => {
  if (MARKETING_BLOG_REVISION_SCOPED_AUDIT_ACTIONS.has(input.action) && !input.revisionId) {
    throw new Error(
      `Marketing blog audit action ${input.action} requires revision_id for traceability.`,
    );
  }
};

export const assertMarketingBlogArticleAllowsEditorial = (article: MarketingBlogArticle): void => {
  if (article.publicationStatus === "ARCHIVED") {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      "Los artículos archivados no admiten operaciones editoriales.",
      { publicationStatus: article.publicationStatus },
    );
  }
};

const NEW_DRAFT_AFTER_LIVE_SOURCE_STATUSES: readonly MarketingBlogPublicationStatus[] = [
  "PUBLISHED",
  "UNPUBLISHED",
];

export const assertMarketingBlogAllowsNewDraftAfterLive = (article: MarketingBlogArticle): void => {
  assertMarketingBlogArticleAllowsEditorial(article);
  if (!NEW_DRAFT_AFTER_LIVE_SOURCE_STATUSES.includes(article.publicationStatus)) {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      "Solo se puede abrir un borrador nuevo después de una publicación vigente o despublicada.",
      { publicationStatus: article.publicationStatus },
    );
  }
  if (!article.publishedRevisionId) {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      "El artículo no tiene una revisión publicada de referencia.",
    );
  }
  if (article.pendingRevisionId) {
    throw new AppError(
      409,
      "MARKETING_BLOG_PENDING_REVISION_EXISTS",
      "Ya existe una revisión editorial vigente pendiente.",
      { pendingRevisionId: article.pendingRevisionId },
    );
  }
};

export const assertMarketingBlogPendingRevision = (
  article: MarketingBlogArticle,
  revisionId: string,
): void => {
  if (article.pendingRevisionId !== revisionId) {
    throw new AppError(
      409,
      "MARKETING_BLOG_OBSOLETE_REVISION",
      "La revisión ya no es la versión editorial vigente del artículo.",
      { revisionId, pendingRevisionId: article.pendingRevisionId },
    );
  }
};

export const assertMarketingBlogRevisionDigest = (
  revision: MarketingBlogRevision,
  expectedContentSha256: string,
): void => {
  if (revision.contentSha256 !== expectedContentSha256.trim().toLowerCase()) {
    throw new AppError(
      409,
      "MARKETING_BLOG_STALE_REVISION",
      "El contenido de la revisión cambió desde la última inspección.",
      { revisionId: revision.id, expectedContentSha256 },
    );
  }
};

export const MARKETING_BLOG_UPDATABLE_DRAFT_WORKFLOW_STATUSES = [
  "DRAFT",
  "CHANGES_REQUESTED",
  "PENDING_REVIEW",
] as const satisfies readonly MarketingBlogWorkflowStatus[];

export const assertMarketingBlogDraftUpdatable = (
  workflowStatus: MarketingBlogWorkflowStatus,
): void => {
  if (
    !(MARKETING_BLOG_UPDATABLE_DRAFT_WORKFLOW_STATUSES as readonly MarketingBlogWorkflowStatus[]).includes(
      workflowStatus,
    )
  ) {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      `La revisión en estado ${workflowStatus} no admite edición de borrador.`,
      { workflowStatus },
    );
  }
};

export const assertMarketingBlogWorkflowTransition = (
  current: MarketingBlogWorkflowStatus,
  allowed: readonly MarketingBlogWorkflowStatus[],
  target: MarketingBlogWorkflowStatus,
): void => {
  if (!allowed.includes(current)) {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      `No se puede pasar de ${current} a ${target}.`,
      { current, target },
    );
  }
};

export const assertMarketingBlogPublicationStatusTransition = (
  current: MarketingBlogPublicationStatus,
  allowed: readonly MarketingBlogPublicationStatus[],
  target: MarketingBlogPublicationStatus,
): void => {
  if (!allowed.includes(current)) {
    throw new AppError(
      409,
      "MARKETING_BLOG_INVALID_TRANSITION",
      `No se puede pasar el artículo de ${current} a ${target}.`,
      { current, target },
    );
  }
};