import type { MarketingBlogArticleDetailResponse } from "../../../api/marketing-blog.api";
import type {
  MarketingBlogContentInput,
  MarketingBlogRevision,
  MarketingBlogWorkflowStatus,
} from "../../../types/marketing-blog";
import { hasUnsavedDraftChanges } from "./marketing-blog-ui";

export const MARKETING_BLOG_RELOAD_CONFIRM_MESSAGE =
  "Se descartarán los cambios locales sin guardar. ¿Recargar la revisión desde el servidor?";

export type MarketingBlogInspectedSnapshot = {
  revisionId: string;
  contentSha256: string;
  content: MarketingBlogContentInput;
  workflowStatus: MarketingBlogWorkflowStatus;
};

export const emptyMarketingBlogContent = (): MarketingBlogContentInput => ({
  title: "",
  summary: "",
  bodyMarkdown: "",
  heroImageObjectKey: null,
  heroImageAlt: null,
  metaTitle: null,
  metaDescription: null,
});

export function revisionToMarketingBlogContent(
  revision: MarketingBlogRevision,
): MarketingBlogContentInput {
  return {
    title: revision.title,
    summary: revision.summary,
    bodyMarkdown: revision.bodyMarkdown,
    heroImageObjectKey: revision.heroImageObjectKey,
    heroImageAlt: revision.heroImageAlt,
    metaTitle: revision.metaTitle,
    metaDescription: revision.metaDescription,
  };
}

export function createInspectedSnapshotFromRevision(
  revision: MarketingBlogRevision,
): MarketingBlogInspectedSnapshot {
  return {
    revisionId: revision.id,
    contentSha256: revision.contentSha256,
    content: revisionToMarketingBlogContent(revision),
    workflowStatus: revision.workflowStatus,
  };
}

export function livePendingMatchesInspected(
  livePending: MarketingBlogRevision | null,
  inspected: MarketingBlogInspectedSnapshot | null,
): boolean {
  if (!inspected || !livePending) {
    return false;
  }
  return (
    livePending.id === inspected.revisionId &&
    livePending.contentSha256 === inspected.contentSha256
  );
}

export function shouldMarkRemoteConflictWhileDirty(
  pendingContentSha256: string | undefined,
  baselineSha: string | null,
  isDirty: boolean,
): boolean {
  return Boolean(
    isDirty && baselineSha && pendingContentSha256 && pendingContentSha256 !== baselineSha,
  );
}

export type MarketingBlogEditorFormState = {
  content: MarketingBlogContentInput;
  baselineContent: MarketingBlogContentInput | null;
  baselineSha: string | null;
  inspected: MarketingBlogInspectedSnapshot | null;
};

export function deriveFormStateFromArticleDetail(
  detail: MarketingBlogArticleDetailResponse,
): MarketingBlogEditorFormState {
  const { pendingRevision, publishedRevision } = detail;
  if (pendingRevision) {
    const content = revisionToMarketingBlogContent(pendingRevision);
    return {
      content,
      baselineContent: content,
      baselineSha: pendingRevision.contentSha256,
      inspected: createInspectedSnapshotFromRevision(pendingRevision),
    };
  }
  if (publishedRevision) {
    const content = revisionToMarketingBlogContent(publishedRevision);
    return {
      content,
      baselineContent: content,
      baselineSha: publishedRevision.contentSha256,
      inspected: null,
    };
  }
  const empty = emptyMarketingBlogContent();
  return {
    content: empty,
    baselineContent: null,
    baselineSha: null,
    inspected: null,
  };
}

export function computeServerSyncToken(
  detail: MarketingBlogArticleDetailResponse | undefined,
): string | null {
  if (!detail) {
    return null;
  }
  const pending = detail.pendingRevision;
  if (pending) {
    return `pending:${pending.id}:${pending.contentSha256}:${pending.updatedAt}`;
  }
  const published = detail.publishedRevision;
  if (published) {
    return `published:${published.id}:${published.contentSha256}:${published.updatedAt}`;
  }
  return `article:${detail.article.id}:${detail.article.updatedAt}`;
}

export function blockReasonForInspectedEditorial(options: {
  remoteConflict: boolean;
  isDirty: boolean;
  inspected: MarketingBlogInspectedSnapshot | null;
  livePending: MarketingBlogRevision | null;
}): string | null {
  if (options.remoteConflict) {
    return "Hay un conflicto de revisión. Recargá desde el servidor antes de continuar.";
  }
  if (options.isDirty) {
    return "Guardá el borrador antes de continuar.";
  }
  if (!options.inspected) {
    return "No hay una revisión inspeccionada para esta acción.";
  }
  if (!livePendingMatchesInspected(options.livePending, options.inspected)) {
    return "La revisión vigente no coincide con la inspeccionada. Recargá el artículo.";
  }
  return null;
}

export function canRunInspectedEditorialAction(options: {
  remoteConflict: boolean;
  isDirty: boolean;
  inspected: MarketingBlogInspectedSnapshot | null;
  livePending: MarketingBlogRevision | null;
}): boolean {
  return blockReasonForInspectedEditorial(options) === null;
}

export function isMarketingBlogFormFieldsDisabled(options: {
  isNew: boolean;
  isMutationPending: boolean;
  draftEditable: boolean;
}): boolean {
  if (options.isMutationPending) {
    return true;
  }
  if (options.isNew) {
    return false;
  }
  return !options.draftEditable;
}

export { hasUnsavedDraftChanges };