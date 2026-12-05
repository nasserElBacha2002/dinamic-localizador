import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketingBlogRevision } from "../../../types/marketing-blog";
import {
  applyLivePendingToSession,
  applyReloadFailureToSession,
  applyReloadSuccessToSession,
  beginLocalEditSession,
  buildApproveMutationInput,
  buildUpdateDraftMutationInput,
  canPersistDirtyDraft,
  createInspectedSnapshotFromRevision,
  deriveFormStateFromArticleDetail,
  emptyMarketingBlogEditorSession,
  resolveDisplayedContent,
  resolveInspectedSnapshot,
  selectHistoricalRevisionForInspect,
  shouldMarkRemoteConflictWhileDirty,
} from "./marketing-blog-editor-form";
import { marketingBlogContentEquals } from "./marketing-blog-ui";

const sha = (n: number) => String(n).repeat(64);

const revision = (overrides: Partial<MarketingBlogRevision> = {}): MarketingBlogRevision => ({
  id: "rev-1",
  articleId: "art-1",
  revisionNumber: 1,
  workflowStatus: "DRAFT",
  title: "Título",
  summary: null,
  bodyMarkdown: "cuerpo-local",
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

const articleDetail = (pending: MarketingBlogRevision) =>
  deriveFormStateFromArticleDetail({
    article: { id: "art-1", slug: "s" } as never,
    pendingRevision: pending,
    publishedRevision: null,
  });

describe("marketing blog editor transitions (F107)", () => {
  it("freezes draft base on local edit and keeps mutation ids from frozen snapshot", () => {
    const pending = revision();
    const serverForm = articleDetail(pending);
    let session = beginLocalEditSession(emptyMarketingBlogEditorSession(), serverForm, pending);
    session = {
      ...session,
      dirtyContent: { ...serverForm.content, bodyMarkdown: "editado" },
    };

    const liveNewId = revision({ id: "rev-2", contentSha256: sha(2) });
    session = applyLivePendingToSession(session, liveNewId);
    assert.equal(session.forceRemoteConflict, true);

    const payload = buildUpdateDraftMutationInput({
      articleId: "art-1",
      content: session.dirtyContent!,
      frozen: session.frozenDraftBase!,
    });
    assert.equal(payload.revisionId, "rev-1");
    assert.equal(payload.expectedContentSha256, sha(1));
    assert.equal(payload.content.bodyMarkdown, "editado");
    assert.equal(canPersistDirtyDraft({
      remoteConflict: true,
      frozen: session.frozenDraftBase,
      isDirty: true,
      viewingHistorical: false,
    }), false);
  });

  it("detects hash-only remote change while dirty", () => {
    const frozen = {
      revisionId: "rev-1",
      contentSha256: sha(1),
      baselineContent: { title: "T", summary: null, bodyMarkdown: "a", heroImageObjectKey: null, heroImageAlt: null, metaTitle: null, metaDescription: null },
    };
    const live = revision({ contentSha256: sha(3) });
    assert.equal(shouldMarkRemoteConflictWhileDirty(live, frozen, true), true);
  });

  it("reload failure preserves dirty session; success clears it", () => {
    const pending = revision();
    const serverForm = articleDetail(pending);
    let session = beginLocalEditSession(emptyMarketingBlogEditorSession(), serverForm, pending);
    session = { ...session, dirtyContent: { ...serverForm.content, title: "X" } };

    session = applyReloadFailureToSession(session);
    assert.equal(session.dirtyContent?.title, "X");
    assert.equal(session.forceRemoteConflict, true);

    session = applyReloadSuccessToSession();
    assert.equal(session.dirtyContent, null);
    assert.equal(session.frozenDraftBase, null);
  });

  it("approve without PATCH uses inspected snapshot from clean server form", () => {
    const pending = revision({ workflowStatus: "PENDING_REVIEW", contentSha256: sha(8) });
    const serverForm = articleDetail(pending);
    const inspected = resolveInspectedSnapshot(emptyMarketingBlogEditorSession(), serverForm);
    assert.ok(inspected);
    const approve = buildApproveMutationInput({ articleId: "art-1", inspected: inspected! });
    assert.equal(approve.revisionId, "rev-1");
    assert.equal(approve.expectedContentSha256, sha(8));
  });

  it("historical inspect switches displayed content and blocks dirty save", () => {
    const pending = revision({ bodyMarkdown: "vigente" });
    const serverForm = articleDetail(pending);
    const historic = revision({
      id: "rev-old",
      revisionNumber: 0,
      bodyMarkdown: "histórico",
      contentSha256: sha(5),
    });
    const session = selectHistoricalRevisionForInspect(emptyMarketingBlogEditorSession(), historic);
    const displayed = resolveDisplayedContent(session, serverForm);
    assert.equal(displayed.bodyMarkdown, "histórico");
    assert.equal(
      canPersistDirtyDraft({
        remoteConflict: false,
        frozen: null,
        isDirty: false,
        viewingHistorical: true,
      }),
      false,
    );
    const inspected = resolveInspectedSnapshot(session, serverForm);
    assert.ok(marketingBlogContentEquals(
      inspected!.content,
      createInspectedSnapshotFromRevision(historic).content,
    ));
  });
});