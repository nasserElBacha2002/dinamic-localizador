import type {
  MarketingBlogArticle,
  MarketingBlogContentInput,
  MarketingBlogPublicationStatus,
  MarketingBlogRevision,
  MarketingBlogWorkflowStatus,
} from "../../../types/marketing-blog";

export const publicationStatusLabel: Record<MarketingBlogPublicationStatus, string> = {
  DRAFT: "Borrador",
  PUBLISHED: "Publicado",
  UNPUBLISHED: "Despublicado",
  ARCHIVED: "Archivado",
};

export const workflowStatusLabel: Record<MarketingBlogWorkflowStatus, string> = {
  DRAFT: "Borrador",
  PENDING_REVIEW: "En revisión",
  CHANGES_REQUESTED: "Cambios solicitados",
  APPROVED: "Aprobado",
};

export function marketingBlogWorkflowStatusLabel(
  status: MarketingBlogWorkflowStatus | null | undefined,
): string {
  if (!status) {
    return "—";
  }
  return workflowStatusLabel[status] ?? String(status);
}

/** Short revision id or content hash prefix for inspect cards; neutral when missing. */
export function formatMarketingBlogInspectableToken(
  value: string | null | undefined,
  prefixLength = 8,
): string {
  if (typeof value !== "string") {
    return "—";
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return "—";
  }
  if (trimmed.length <= prefixLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, prefixLength)}…`;
}

export const actionLogResultLabel = {
  SUCCESS: "OK",
  DENIED: "Denegado",
  ERROR: "Error",
} as const;

export const credentialStatusLabel = {
  ACTIVE: "Activa",
  EXPIRED: "Expirada",
  REVOKED: "Revocada",
} as const;

export function canShowPublisherActions(isPublisher: boolean): boolean {
  return isPublisher;
}

export function isStaleRevisionError(code: string | undefined): boolean {
  return code === "MARKETING_BLOG_STALE_REVISION" || code === "MARKETING_BLOG_OBSOLETE_REVISION";
}

export function marketingBlogContentEquals(
  a: MarketingBlogContentInput,
  b: MarketingBlogContentInput,
): boolean {
  return (
    a.title === b.title &&
    a.summary === b.summary &&
    a.bodyMarkdown === b.bodyMarkdown &&
    a.heroImageObjectKey === b.heroImageObjectKey &&
    a.heroImageAlt === b.heroImageAlt &&
    a.metaTitle === b.metaTitle &&
    a.metaDescription === b.metaDescription
  );
}

export function hasUnsavedDraftChanges(
  content: MarketingBlogContentInput,
  baseline: MarketingBlogContentInput | null,
): boolean {
  if (!baseline) {
    return false;
  }
  return !marketingBlogContentEquals(content, baseline);
}

export function blockReasonIfDirty(isDirty: boolean): string | null {
  if (!isDirty) {
    return null;
  }
  return "Guardá el borrador antes de continuar.";
}

export function articleAllowsEditorialMutations(
  article: MarketingBlogArticle | undefined,
): boolean {
  return Boolean(article && article.publicationStatus !== "ARCHIVED");
}

export function canSaveDraft(options: {
  isNew: boolean;
  pendingRevision: MarketingBlogRevision | null;
  isMutationPending: boolean;
  article: MarketingBlogArticle | undefined;
  remoteConflict?: boolean;
  viewingHistorical?: boolean;
}): boolean {
  if (options.isMutationPending || options.remoteConflict || options.viewingHistorical) {
    return false;
  }
  if (options.isNew) {
    return true;
  }
  if (!options.article || !options.pendingRevision) {
    return false;
  }
  if (!articleAllowsEditorialMutations(options.article)) {
    return false;
  }
  const status = options.pendingRevision.workflowStatus;
  return status === "DRAFT" || status === "CHANGES_REQUESTED" || status === "PENDING_REVIEW";
}

export function canSubmitToReview(options: {
  inspectedWorkflowStatus: MarketingBlogWorkflowStatus | null;
  isDirty: boolean;
  isMutationPending: boolean;
  remoteConflict: boolean;
  inspectedMatchesLive: boolean;
  article: MarketingBlogArticle | undefined;
}): boolean {
  if (
    options.isMutationPending ||
    options.isDirty ||
    options.remoteConflict ||
    !options.inspectedMatchesLive ||
    !articleAllowsEditorialMutations(options.article) ||
    !options.inspectedWorkflowStatus
  ) {
    return false;
  }
  return (
    options.inspectedWorkflowStatus === "DRAFT" ||
    options.inspectedWorkflowStatus === "CHANGES_REQUESTED"
  );
}

export function canRequestEditorialChanges(options: {
  inspectedWorkflowStatus: MarketingBlogWorkflowStatus | null;
  isDirty: boolean;
  isMutationPending: boolean;
  remoteConflict: boolean;
  inspectedMatchesLive: boolean;
  article: MarketingBlogArticle | undefined;
}): boolean {
  if (
    options.isMutationPending ||
    options.isDirty ||
    options.remoteConflict ||
    !options.inspectedMatchesLive ||
    !articleAllowsEditorialMutations(options.article) ||
    !options.inspectedWorkflowStatus
  ) {
    return false;
  }
  return options.inspectedWorkflowStatus === "PENDING_REVIEW";
}

export function canApproveAndPublish(options: {
  isPublisher: boolean;
  inspectedWorkflowStatus: MarketingBlogWorkflowStatus | null;
  isDirty: boolean;
  isMutationPending: boolean;
  remoteConflict: boolean;
  inspectedMatchesLive: boolean;
  article: MarketingBlogArticle | undefined;
}): boolean {
  if (
    !options.isPublisher ||
    options.isMutationPending ||
    options.isDirty ||
    options.remoteConflict ||
    !options.inspectedMatchesLive ||
    !articleAllowsEditorialMutations(options.article) ||
    !options.inspectedWorkflowStatus
  ) {
    return false;
  }
  return options.inspectedWorkflowStatus === "PENDING_REVIEW";
}

export function canStartDraftFromPublished(options: {
  article: MarketingBlogArticle | undefined;
  pendingRevision: MarketingBlogRevision | null;
  publishedRevision: MarketingBlogRevision | null;
  isMutationPending: boolean;
  remoteConflict?: boolean;
  isDirty?: boolean;
}): boolean {
  if (
    options.isMutationPending ||
    options.remoteConflict ||
    options.isDirty ||
    !options.article ||
    !options.publishedRevision
  ) {
    return false;
  }
  if (options.pendingRevision) {
    return false;
  }
  if (!articleAllowsEditorialMutations(options.article)) {
    return false;
  }
  return (
    options.article.publicationStatus === "PUBLISHED" ||
    options.article.publicationStatus === "UNPUBLISHED"
  );
}

export function canUnpublishArticle(options: {
  isPublisher: boolean;
  article: MarketingBlogArticle | undefined;
  isMutationPending: boolean;
}): boolean {
  if (!options.isPublisher || options.isMutationPending || !options.article) {
    return false;
  }
  return options.article.publicationStatus === "PUBLISHED";
}

export function canArchiveArticle(options: {
  isPublisher: boolean;
  article: MarketingBlogArticle | undefined;
  isMutationPending: boolean;
}): boolean {
  if (!options.isPublisher || options.isMutationPending || !options.article) {
    return false;
  }
  return options.article.publicationStatus !== "ARCHIVED";
}