import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketingBlogArticle, MarketingBlogRevision } from "../../../types/marketing-blog";
import {
  blockReasonForInspectedEditorial,
  canRunInspectedEditorialAction,
  createInspectedSnapshotFromRevision,
  deriveFormStateFromArticleDetail,
  freezeInspectedSnapshotForLocalEdit,
  livePendingMatchesInspected,
  reduceMarketingBlogEditorSession,
  revisionToMarketingBlogContent,
  emptyMarketingBlogEditorSession,
  normalizeMarketingBlogContentInput,
  resolveDisplayedContent,
  sanitizeMarketingBlogInspectedSnapshot,
  shouldMarkRemoteConflictWhileDirty,
} from "./marketing-blog-editor-form";
import { renderSanitizedMarkdownPreview } from "../../../utils/sanitize-markdown-preview";
import {
  canApproveAndPublish,
  canSaveDraft,
  canSubmitToReview,
} from "./marketing-blog-ui";

const sha = (n: number) => String(n).repeat(64);

const revision = (overrides: Partial<MarketingBlogRevision> = {}): MarketingBlogRevision => ({
  id: "rev-1",
  articleId: "art-1",
  revisionNumber: 1,
  workflowStatus: "DRAFT",
  title: "Título",
  summary: null,
  bodyMarkdown: "cuerpo",
  heroImageObjectKey: null,
  heroImageAlt: null,
  metaTitle: null,
  metaDescription: null,
  contentSha256: sha(1),
  authorUserId: null,
  authorCredentialId: null,
  submittedAt: null,
  changesRequestedAt: null,
  changesRequestedByUserId: null,
  changesRequestNote: null,
  approvedAt: null,
  approvedByUserId: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...overrides,
});

const article = (status: MarketingBlogArticle["publicationStatus"] = "DRAFT"): MarketingBlogArticle =>
  ({
    id: "art-1",
    slug: "slug",
    publicationStatus: status,
    pendingRevisionId: "rev-1",
    publishedRevisionId: null,
  }) as MarketingBlogArticle;

describe("marketing blog editor form sync", () => {
  it("keeps markdown preview safe after meta-only edit when dirty content carries null bodyMarkdown", () => {
    const pending = revision({
      id: "627482C4-57CF-4B82-BCDE-77F0400A4FA9",
      contentSha256: `1f5b6239${"a".repeat(56)}`,
      title: "Grupo de WhatsApp para coordinar limpieza: qué resuelve y qué no",
      bodyMarkdown: "## Cuerpo vigente",
    });
    const context = {
      serverForm: deriveFormStateFromArticleDetail({
        article: article(),
        pendingRevision: pending,
        publishedRevision: null,
      }),
      pendingRevision: pending,
      isMutationPending: false,
    };
  const afterMetaEdit = reduceMarketingBlogEditorSession(
      emptyMarketingBlogEditorSession(),
      {
        type: "patch_content",
        updater: (prev) => ({ ...prev, metaTitle: "WhatsApp para coordinar limpieza" }),
      },
      context,
    );
    const corrupted = {
      ...afterMetaEdit,
      dirtyContent: {
        ...afterMetaEdit.dirtyContent!,
        bodyMarkdown: null as unknown as string,
      },
    };
    const displayed = resolveDisplayedContent(corrupted, context.serverForm);
    assert.equal(displayed.bodyMarkdown, "");
    assert.doesNotThrow(() => renderSanitizedMarkdownPreview(displayed.bodyMarkdown));
    assert.equal(displayed.metaTitle, "WhatsApp para coordinar limpieza");
  });

  it("matches inspected revision hash case-insensitively against live pending", () => {
    const pending = revision({ contentSha256: sha(3).toUpperCase() });
    const inspected = createInspectedSnapshotFromRevision(pending);
    assert.equal(livePendingMatchesInspected(pending, inspected), true);
  });

  it("normalizes non-string meta title into render-safe text for SEO helpers", () => {
    const normalized = normalizeMarketingBlogContentInput({
      title: "Título",
      summary: null,
      bodyMarkdown: "",
      heroImageObjectKey: null,
      heroImageAlt: null,
      metaTitle: 12 as unknown as string,
      metaDescription: null,
    });
    assert.equal(normalized.metaTitle, "12");
  });

  it("coerces null title and bodyMarkdown from revision rows into editable strings", () => {
    const mapped = revisionToMarketingBlogContent(
      revision({ title: null as unknown as string, bodyMarkdown: null as unknown as string }),
    );
    assert.equal(mapped.title, "");
    assert.equal(mapped.bodyMarkdown, "");
  });

  it("sanitizes null revision id/hash and refills freeze from pending revision on first local edit", () => {
    const pending = revision({
      id: "0bb88670-57cf-4b82-bcde-77f0400a4fa9",
      contentSha256: sha(2),
    });
    const malformed = sanitizeMarketingBlogInspectedSnapshot({
      revisionId: null as unknown as string,
      contentSha256: null as unknown as string,
      content: revisionToMarketingBlogContent(pending),
      workflowStatus: "DRAFT",
    });
    assert.equal(malformed?.revisionId, "");
    assert.equal(malformed?.contentSha256, "");

    const frozen = freezeInspectedSnapshotForLocalEdit({
      serverInspected: malformed,
      pendingRevision: pending,
    });
    assert.equal(frozen?.revisionId, pending.id);
    assert.equal(frozen?.contentSha256, sha(2));

    const context = {
      serverForm: deriveFormStateFromArticleDetail({
        article: article(),
        pendingRevision: pending,
        publishedRevision: null,
      }),
      pendingRevision: pending,
      isMutationPending: false,
    };
    context.serverForm.inspected = malformed;
    const next = reduceMarketingBlogEditorSession(
      emptyMarketingBlogEditorSession(),
      {
        type: "patch_content",
        updater: (prev) => ({ ...prev, metaTitle: "seo" }),
      },
      context,
    );
    assert.equal(next.frozenInspected?.revisionId, pending.id);
    assert.equal(next.frozenInspected?.contentSha256, sha(2));
  });

  it("derives baseline and inspected snapshot from pending revision", () => {
    const pending = revision();
    const state = deriveFormStateFromArticleDetail({
      article: article(),
      pendingRevision: pending,
      publishedRevision: null,
    });
    assert.equal(state.baselineSha, sha(1));
    assert.deepEqual(state.content, revisionToMarketingBlogContent(pending));
    assert.equal(state.inspected?.revisionId, "rev-1");
  });

  it("marks remote conflict when dirty and server sha diverges", () => {
    const frozen = {
      revisionId: "rev-1",
      contentSha256: sha(1),
      baselineContent: revisionToMarketingBlogContent(revision()),
    };
    const liveSha2 = revision({ contentSha256: sha(2) });
    assert.equal(shouldMarkRemoteConflictWhileDirty(liveSha2, frozen, true), true);
    assert.equal(shouldMarkRemoteConflictWhileDirty(revision(), frozen, true), false);
    assert.equal(shouldMarkRemoteConflictWhileDirty(liveSha2, frozen, false), false);
  });

  it("blocks editorial actions on conflict, dirty form, or live mismatch", () => {
    const inspected = createInspectedSnapshotFromRevision(revision());
    const live = revision({ contentSha256: sha(2) });

    assert.equal(
      blockReasonForInspectedEditorial({
        remoteConflict: true,
        isDirty: false,
        inspected,
        livePending: revision(),
      })?.includes("conflicto"),
      true,
    );
    assert.equal(
      canRunInspectedEditorialAction({
        remoteConflict: false,
        isDirty: true,
        inspected,
        livePending: revision(),
      }),
      false,
    );
    assert.equal(livePendingMatchesInspected(live, inspected), false);
    assert.equal(
      canRunInspectedEditorialAction({
        remoteConflict: false,
        isDirty: false,
        inspected,
        livePending: live,
      }),
      false,
    );
    assert.equal(
      canRunInspectedEditorialAction({
        remoteConflict: false,
        isDirty: false,
        inspected,
        livePending: revision(),
      }),
      true,
    );
  });

  it("allows approve with inspected hash when clean and in review (no prior PATCH)", () => {
    const pending = revision({ workflowStatus: "PENDING_REVIEW", contentSha256: sha(9) });
    const editorialBase = {
      isDirty: false,
      isMutationPending: false,
      remoteConflict: false,
      inspectedMatchesLive: true,
      article: article("DRAFT"),
      inspectedWorkflowStatus: pending.workflowStatus,
    };
    assert.equal(canSubmitToReview(editorialBase), false);
    assert.equal(
      canApproveAndPublish({ ...editorialBase, isPublisher: true }),
      true,
    );
  });

  it("disables draft save for archived articles and approved-only workflow", () => {
    assert.equal(
      canSaveDraft({
        isNew: false,
        pendingRevision: revision({ workflowStatus: "APPROVED" }),
        isMutationPending: false,
        article: article("PUBLISHED"),
      }),
      false,
    );
    assert.equal(
      canSaveDraft({
        isNew: false,
        pendingRevision: revision(),
        isMutationPending: false,
        article: article("ARCHIVED"),
      }),
      false,
    );
  });
});