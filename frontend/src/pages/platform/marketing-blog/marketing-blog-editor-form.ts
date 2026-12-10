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

/** Base congelada al iniciar edición local (F103/F104): no sigue al refetch remoto. */
export type FrozenDraftEditBase = {
  revisionId: string;
  contentSha256: string;
  baselineContent: MarketingBlogContentInput;
};

export type MarketingBlogEditorSessionState = {
  dirtyContent: MarketingBlogContentInput | null;
  frozenInspected: MarketingBlogInspectedSnapshot | null;
  frozenDraftBase: FrozenDraftEditBase | null;
  forceRemoteConflict: boolean;
  historicalRevision: MarketingBlogRevision | null;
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

function coerceOptionalEditorText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string") {
    return value.length === 0 ? null : value;
  }
  const text = String(value);
  return text.length === 0 ? null : text;
}

function coerceRequiredText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}

/** Canonical editor content shape: safe for inputs, preview markdown, and save payloads. */
export function normalizeMarketingBlogContentInput(
  content: MarketingBlogContentInput,
): MarketingBlogContentInput {
  return {
    title: coerceRequiredText(content.title),
    summary: content.summary === null || content.summary === undefined ? null : String(content.summary),
    bodyMarkdown: coerceRequiredText(content.bodyMarkdown),
    heroImageObjectKey: coerceOptionalEditorText(content.heroImageObjectKey),
    heroImageAlt: coerceOptionalEditorText(content.heroImageAlt),
    metaTitle: coerceOptionalEditorText(content.metaTitle),
    metaDescription: coerceOptionalEditorText(content.metaDescription),
  };
}

export function revisionToMarketingBlogContent(
  revision: MarketingBlogRevision,
): MarketingBlogContentInput {
  return normalizeMarketingBlogContentInput({
    title: revision.title ?? "",
    summary: revision.summary,
    bodyMarkdown: revision.bodyMarkdown ?? "",
    heroImageObjectKey: revision.heroImageObjectKey,
    heroImageAlt: revision.heroImageAlt,
    metaTitle: revision.metaTitle,
    metaDescription: revision.metaDescription,
  });
}

function coerceInspectableRevisionField(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

/** Canonical inspected snapshot shape for server form, freeze-on-edit, and render. */
export function sanitizeMarketingBlogInspectedSnapshot(
  input: MarketingBlogInspectedSnapshot | null | undefined,
): MarketingBlogInspectedSnapshot | null {
  if (!input) {
    return null;
  }
  return {
    revisionId: coerceInspectableRevisionField(input.revisionId),
    contentSha256: coerceInspectableRevisionField(input.contentSha256).toLowerCase(),
    content: normalizeMarketingBlogContentInput(input.content),
    workflowStatus: input.workflowStatus,
  };
}

export function createInspectedSnapshotFromRevision(
  revision: MarketingBlogRevision,
): MarketingBlogInspectedSnapshot {
  return sanitizeMarketingBlogInspectedSnapshot({
    revisionId: revision.id,
    contentSha256: revision.contentSha256,
    content: revisionToMarketingBlogContent(revision),
    workflowStatus: revision.workflowStatus,
  })!;
}

/** Freeze inspected metadata when local edits start (align with server form or pending revision). */
export function freezeInspectedSnapshotForLocalEdit(input: {
  serverInspected: MarketingBlogInspectedSnapshot | null | undefined;
  pendingRevision: MarketingBlogRevision | null;
}): MarketingBlogInspectedSnapshot | null {
  const fromPending = input.pendingRevision
    ? createInspectedSnapshotFromRevision(input.pendingRevision)
    : null;
  const fromServer = sanitizeMarketingBlogInspectedSnapshot(input.serverInspected);
  if (!fromServer && !fromPending) {
    return null;
  }
  if (!fromServer) {
    return fromPending;
  }
  if (!fromPending) {
    return fromServer;
  }
  return {
    revisionId: fromServer.revisionId || fromPending.revisionId,
    contentSha256: fromServer.contentSha256 || fromPending.contentSha256,
    content: fromPending?.content ?? fromServer.content,
    workflowStatus: fromPending?.workflowStatus ?? fromServer.workflowStatus,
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
    coerceInspectableRevisionField(livePending.contentSha256).toLowerCase() ===
      inspected.contentSha256.trim().toLowerCase()
  );
}

export function createFrozenDraftEditBaseFromPending(
  pending: MarketingBlogRevision,
): FrozenDraftEditBase {
  return {
    revisionId: pending.id,
    contentSha256: pending.contentSha256,
    baselineContent: revisionToMarketingBlogContent(pending),
  };
}

export function createFrozenDraftEditBaseFromServerForm(
  serverForm: MarketingBlogEditorFormState | null,
  pendingRevision: MarketingBlogRevision | null,
): FrozenDraftEditBase | null {
  if (pendingRevision) {
    return createFrozenDraftEditBaseFromPending(pendingRevision);
  }
  if (serverForm?.baselineContent && serverForm.baselineSha) {
    return {
      revisionId: serverForm.inspected?.revisionId ?? "",
      contentSha256: serverForm.baselineSha,
      baselineContent: serverForm.baselineContent,
    };
  }
  return null;
}

export function livePendingMatchesFrozenDraft(
  livePending: MarketingBlogRevision | null,
  frozen: FrozenDraftEditBase | null,
): boolean {
  if (!frozen || !livePending) {
    return false;
  }
  return (
    livePending.id === frozen.revisionId &&
    coerceInspectableRevisionField(livePending.contentSha256).toLowerCase() ===
      coerceInspectableRevisionField(frozen.contentSha256).toLowerCase()
  );
}

export function shouldMarkRemoteConflictWhileDirty(
  livePending: MarketingBlogRevision | null | undefined,
  frozen: FrozenDraftEditBase | null,
  isDirty: boolean,
): boolean {
  if (!isDirty || !frozen) {
    return false;
  }
  if (!livePending) {
    return true;
  }
  return !livePendingMatchesFrozenDraft(livePending, frozen);
}

export function buildUpdateDraftMutationInput(input: {
  articleId: string;
  content: MarketingBlogContentInput;
  frozen: FrozenDraftEditBase;
}): {
  articleId: string;
  revisionId: string;
  expectedContentSha256: string;
  content: MarketingBlogContentInput;
} {
  return {
    articleId: input.articleId,
    revisionId: input.frozen.revisionId,
    expectedContentSha256: input.frozen.contentSha256,
    content: input.content,
  };
}

export function canPersistDirtyDraft(options: {
  remoteConflict: boolean;
  frozen: FrozenDraftEditBase | null;
  isDirty: boolean;
  viewingHistorical: boolean;
}): boolean {
  if (options.viewingHistorical || options.remoteConflict || !options.isDirty || !options.frozen) {
    return false;
  }
  return true;
}

export const emptyMarketingBlogEditorSession = (): MarketingBlogEditorSessionState => ({
  dirtyContent: null,
  frozenInspected: null,
  frozenDraftBase: null,
  forceRemoteConflict: false,
  historicalRevision: null,
});

export function beginLocalEditSession(
  session: MarketingBlogEditorSessionState,
  serverForm: MarketingBlogEditorFormState | null,
  pendingRevision: MarketingBlogRevision | null,
): MarketingBlogEditorSessionState {
  if (session.dirtyContent !== null) {
    return session;
  }
  const frozenDraftBase = createFrozenDraftEditBaseFromServerForm(serverForm, pendingRevision);
  return {
    ...session,
    historicalRevision: null,
    frozenDraftBase,
    frozenInspected:
      freezeInspectedSnapshotForLocalEdit({
        serverInspected: serverForm?.inspected ?? session.frozenInspected,
        pendingRevision: pendingRevision,
      }) ?? session.frozenInspected,
  };
}

export function applyLivePendingToSession(
  session: MarketingBlogEditorSessionState,
  livePending: MarketingBlogRevision | null,
): MarketingBlogEditorSessionState {
  if (!session.dirtyContent || !session.frozenDraftBase) {
    return session;
  }
  const conflict = shouldMarkRemoteConflictWhileDirty(livePending, session.frozenDraftBase, true);
  return {
    ...session,
    forceRemoteConflict: session.forceRemoteConflict || conflict,
  };
}

export function applyReloadFailureToSession(
  session: MarketingBlogEditorSessionState,
): MarketingBlogEditorSessionState {
  return {
    ...session,
    forceRemoteConflict: true,
  };
}

export function applyReloadSuccessToSession(): MarketingBlogEditorSessionState {
  return emptyMarketingBlogEditorSession();
}

export function selectHistoricalRevisionForInspect(
  session: MarketingBlogEditorSessionState,
  revision: MarketingBlogRevision,
): MarketingBlogEditorSessionState {
  return {
    ...session,
    historicalRevision: revision,
  };
}

export function clearHistoricalRevisionInspect(
  session: MarketingBlogEditorSessionState,
): MarketingBlogEditorSessionState {
  return {
    ...session,
    historicalRevision: null,
  };
}

export function isViewingHistoricalInspect(session: MarketingBlogEditorSessionState): boolean {
  return session.historicalRevision !== null;
}

export function resolveHistoricalDisplayContent(
  session: MarketingBlogEditorSessionState,
): MarketingBlogContentInput | null {
  if (!session.historicalRevision) {
    return null;
  }
  return revisionToMarketingBlogContent(session.historicalRevision);
}

export function resolveLiveEditContent(
  session: MarketingBlogEditorSessionState,
  serverForm: MarketingBlogEditorFormState | null,
): MarketingBlogContentInput {
  return session.dirtyContent ?? serverForm?.content ?? emptyMarketingBlogContent();
}

export function resolveDisplayedContent(
  session: MarketingBlogEditorSessionState,
  serverForm: MarketingBlogEditorFormState | null,
): MarketingBlogContentInput {
  const historical = resolveHistoricalDisplayContent(session);
  if (historical) {
    return normalizeMarketingBlogContentInput(historical);
  }
  return normalizeMarketingBlogContentInput(resolveLiveEditContent(session, serverForm));
}

export function resolveLocalEditDirty(session: MarketingBlogEditorSessionState): boolean {
  if (session.dirtyContent === null || session.historicalRevision !== null) {
    return false;
  }
  const baseline = session.frozenDraftBase?.baselineContent ?? null;
  if (!baseline) {
    return false;
  }
  return hasUnsavedDraftChanges(session.dirtyContent, baseline);
}

export function resolveDirtyBaseline(
  session: MarketingBlogEditorSessionState,
  serverForm: MarketingBlogEditorFormState | null,
): MarketingBlogContentInput | null {
  if (session.frozenDraftBase) {
    return session.frozenDraftBase.baselineContent;
  }
  return serverForm?.baselineContent ?? null;
}

export function resolveInspectedSnapshot(
  session: MarketingBlogEditorSessionState,
  serverForm: MarketingBlogEditorFormState | null,
): MarketingBlogInspectedSnapshot | null {
  if (session.historicalRevision) {
    return null;
  }
  if (session.dirtyContent) {
    return sanitizeMarketingBlogInspectedSnapshot(session.frozenInspected);
  }
  return sanitizeMarketingBlogInspectedSnapshot(serverForm?.inspected ?? null);
}

export function resolveHistoricalInspectSnapshot(
  session: MarketingBlogEditorSessionState,
): MarketingBlogInspectedSnapshot | null {
  if (!session.historicalRevision) {
    return null;
  }
  return createInspectedSnapshotFromRevision(session.historicalRevision);
}

export function isHistoricalReadOnlyInspect(session: MarketingBlogEditorSessionState): boolean {
  return session.historicalRevision !== null;
}

export type MarketingBlogEditorSessionContext = {
  serverForm: MarketingBlogEditorFormState | null;
  pendingRevision: MarketingBlogRevision | null;
  isMutationPending: boolean;
};

export type MarketingBlogEditorSessionAction =
  | {
      type: "patch_content";
      updater: (prev: MarketingBlogContentInput) => MarketingBlogContentInput;
    }
  | { type: "reload_success" }
  | { type: "reload_failure" }
  | { type: "select_historical"; revision: MarketingBlogRevision; discardLocalEdits: boolean }
  | { type: "clear_historical" }
  | { type: "save_success" };

export function reduceMarketingBlogEditorSession(
  session: MarketingBlogEditorSessionState,
  action: MarketingBlogEditorSessionAction,
  context: MarketingBlogEditorSessionContext,
): MarketingBlogEditorSessionState {
  if (context.isMutationPending && action.type !== "reload_failure") {
    return session;
  }

  switch (action.type) {
    case "patch_content": {
      if (session.historicalRevision) {
        return session;
      }
      if (session.dirtyContent === null) {
        const frozenDraftBase = createFrozenDraftEditBaseFromServerForm(
          context.serverForm,
          context.pendingRevision,
        );
        const base =
          context.serverForm?.content ?? session.dirtyContent ?? emptyMarketingBlogContent();
        return {
          ...session,
          historicalRevision: null,
          frozenDraftBase,
          frozenInspected: freezeInspectedSnapshotForLocalEdit({
            serverInspected: context.serverForm?.inspected,
            pendingRevision: context.pendingRevision,
          }),
          dirtyContent: normalizeMarketingBlogContentInput(action.updater(base)),
        };
      }
      return {
        ...session,
        dirtyContent: normalizeMarketingBlogContentInput(action.updater(session.dirtyContent)),
      };
    }
    case "reload_success":
    case "save_success":
      return emptyMarketingBlogEditorSession();
    case "reload_failure":
      return applyReloadFailureToSession(session);
    case "select_historical":
      if (!action.discardLocalEdits && session.dirtyContent !== null) {
        return session;
      }
      return {
        ...emptyMarketingBlogEditorSession(),
        historicalRevision: action.revision,
      };
    case "clear_historical":
      return clearHistoricalRevisionInspect(session);
    default:
      return session;
  }
}

export function canReloadOrChangeRevisionInspect(context: {
  isMutationPending: boolean;
}): boolean {
  return !context.isMutationPending;
}

export function buildApproveMutationInput(input: {
  articleId: string;
  inspected: MarketingBlogInspectedSnapshot;
}): {
  articleId: string;
  revisionId: string;
  expectedContentSha256: string;
} {
  return {
    articleId: input.articleId,
    revisionId: input.inspected.revisionId,
    expectedContentSha256: input.inspected.contentSha256,
  };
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
  if (
    !options.inspected.revisionId.trim() ||
    !options.inspected.contentSha256.trim()
  ) {
    return "La revisión inspeccionada no tiene identificador o hash. Recargá el artículo.";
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