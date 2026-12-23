import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import userEvent from "@testing-library/user-event";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, it, mock } from "node:test";
import { StrictMode } from "react";
import { Route, Routes } from "react-router";
import type { MarketingBlogArticle, MarketingBlogRevision } from "../../../types/marketing-blog";

const sha = () => "a".repeat(64);

function revision(overrides: Partial<MarketingBlogRevision> = {}): MarketingBlogRevision {
  return {
    id: "rev-pending",
    articleId: "art-1",
    revisionNumber: 2,
    workflowStatus: "DRAFT",
    title: "Grupo de WhatsApp para coordinar limpieza: qué resuelve y qué no",
    summary: null,
    bodyMarkdown: "cuerpo publicado",
    heroImageObjectKey: null,
    heroImageAlt: null,
    metaTitle: null,
    metaDescription: null,
    contentSha256: sha(),
    authorUserId: "user-1",
    authorCredentialId: null,
    submittedAt: null,
    changesRequestedAt: null,
    changesRequestedByUserId: null,
    changesRequestNote: null,
    approvedAt: null,
    approvedByUserId: null,
    createdAt: "2026-12-09T00:00:00Z",
    updatedAt: "2026-12-09T00:00:00Z",
    ...overrides,
  };
}

const articleRow: MarketingBlogArticle = {
  id: "art-1",
  slug: "grupo-de-whatsapp-para-coordinar-personal-de-limpieza",
  publicationStatus: "PUBLISHED",
  publishedRevisionId: "rev-published",
  pendingRevisionId: "0BB88670-57CF-4B82-BCDE-77F0400A4FA9",
  publishedAt: "2026-12-01T00:00:00Z",
  publishedContentAt: "2026-12-01T00:00:00Z",
  unpublishedAt: null,
  archivedAt: null,
  slugLocked: true,
  createdByUserId: "user-1",
  createdByCredentialId: null,
  createdByIntegrationIdentityId: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-09T00:00:00Z",
};

const publishedRevision = revision({
  id: "rev-published",
  revisionNumber: 1,
  workflowStatus: "APPROVED",
  bodyMarkdown: "cuerpo publicado",
});

/** Mirrors human GET detail when revision JSON carries null in required text columns. */
const pendingRevision = revision({
  id: "0BB88670-57CF-4B82-BCDE-77F0400A4FA9",
  title: null as unknown as string,
  bodyMarkdown: null as unknown as string,
  summary: null,
  metaTitle: null,
  metaDescription: null,
  contentSha256: null as unknown as string,
});

afterEach(() => {
  cleanup();
  mock.restoreAll();
});

const platformAdminAuth = {
  user: {
    id: "user-1",
    email: "admin@example.com",
    name: "Admin",
    role: "ADMIN",
    isPlatformAdmin: true,
  },
  token: "token",
  isLoading: false,
  isAuthenticated: true,
  login: async () => ({
    requiresTwoFactor: false,
    token: "token",
    user: {
      id: "user-1",
      email: "admin@example.com",
      name: "Admin",
      role: "ADMIN",
      isPlatformAdmin: true,
    },
  }),
  completeTwoFactorLogin: () => undefined,
  logout: () => undefined,
};

type EditorDetail = {
  article: MarketingBlogArticle;
  pendingRevision: MarketingBlogRevision;
  publishedRevision: MarketingBlogRevision | null;
};
type RevisionSummary = Omit<MarketingBlogRevision, "bodyMarkdown">;

let editorDetail: EditorDetail;
let revisionHistory: RevisionSummary[];

function mockMarketingBlogEditorHooks(
  detail: EditorDetail,
  history: RevisionSummary[] = detail.publishedRevision ? [detail.publishedRevision] : [],
) {
  editorDetail = detail;
  revisionHistory = history;
  mock.module("../../../hooks/useMarketingBlog", {
    namedExports: {
      useMarketingBlogCapabilities: () => ({
        data: { isPublisher: true },
        isLoading: false,
      }),
      useMarketingBlogArticle: () => ({
        data: editorDetail,
        isLoading: false,
        isError: false,
        error: null,
        refetch: async () => ({ data: editorDetail, isError: false, error: null }),
      }),
      useMarketingBlogActionLogs: () => ({
        data: { items: [], total: 0 },
        isLoading: false,
      }),
      useMarketingBlogRevisions: () => ({
        data: { items: revisionHistory, total: revisionHistory.length },
        isLoading: false,
      }),
      useMarketingBlogMutations: () => ({
        createDraft: { isPending: false, mutateAsync: async () => ({}) },
        updateDraft: { isPending: false, mutateAsync: async () => ({}) },
        uploadMedia: { isPending: false, mutateAsync: async () => ({ objectKey: "k" }) },
        startDraft: { isPending: false, mutateAsync: async () => ({}) },
        submitReview: { isPending: false, mutateAsync: async () => ({}) },
        requestChanges: { isPending: false, mutateAsync: async () => ({}) },
        approve: { isPending: false, mutateAsync: async () => ({}) },
        unpublish: { isPending: false, mutateAsync: async () => ({}) },
        archive: { isPending: false, mutateAsync: async () => ({}) },
      }),
    },
  });
}

describe("MarketingBlogArticleEditorPage", () => {
  it("userEvent.type on Meta título and Meta descripción under StrictMode does not hit the editor fallback", async () => {
    const validSha = `1f5b6239${"a".repeat(56)}`;
    const pendingRevision = revision({
      id: "627482C4-57CF-4B82-BCDE-77F0400A4FA9",
      revisionNumber: 2,
      workflowStatus: "DRAFT",
      title: "Título vigente",
      bodyMarkdown: "## Cuerpo del borrador",
      contentSha256: validSha,
      metaTitle: null,
      metaDescription: null,
    });
    const detailData = {
      article: {
        ...articleRow,
        pendingRevisionId: pendingRevision.id,
      },
      pendingRevision,
      publishedRevision,
    };

    mockMarketingBlogEditorHooks(detailData);

    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { MarketingBlogArticleEditorPage } = await import("./MarketingBlogArticleEditorPage");
    const user = userEvent.setup({ document: globalThis.document });

    const view = renderPage(
      <StrictMode>
        <Routes>
          <Route
            path="/platform/marketing/blog/articles/:articleId"
            element={<MarketingBlogArticleEditorPage />}
          />
        </Routes>
      </StrictMode>,
      {
        initialEntries: ["/platform/marketing/blog/articles/art-1"],
        auth: platformAdminAuth,
      },
    );

    assert.match(document.body.textContent ?? "", /627482C4/);
    assert.match(document.body.textContent ?? "", /1f5b6239/);

    const metaTitleInput = view.getByLabelText("Meta título");
    await user.type(metaTitleInput, "W");

    await waitFor(() => {
      assert.equal((metaTitleInput as HTMLInputElement).value, "W");
      assert.equal(view.queryByText("No se pudo mostrar el editor"), null);
    });

    const metaDescriptionInput = view.getByLabelText("Meta descripción");
    await user.type(metaDescriptionInput, "Descripción");

    await waitFor(() => {
      assert.equal((metaDescriptionInput as HTMLTextAreaElement).value, "Descripción");
      assert.equal(view.queryByText("No se pudo mostrar el editor"), null);
    });

    clearActiveTestQueryClients();
  });

  it("pasting Meta título on a draft with revisionId and contentSha256 present does not hit the editor fallback", async () => {
    const validSha = `1f5b6239${"a".repeat(56)}`;
    const pendingRevision = revision({
      id: "627482C4-57CF-4B82-BCDE-77F0400A4FA9",
      revisionNumber: 2,
      workflowStatus: "DRAFT",
      title: "Grupo de WhatsApp para coordinar limpieza: qué resuelve y qué no",
      bodyMarkdown: "## Cuerpo del borrador",
      contentSha256: validSha,
      metaTitle: null,
      metaDescription: null,
    });
    const detailData = {
      article: {
        ...articleRow,
        pendingRevisionId: pendingRevision.id,
      },
      pendingRevision,
      publishedRevision,
    };

    mockMarketingBlogEditorHooks(detailData);

    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { MarketingBlogArticleEditorPage } = await import("./MarketingBlogArticleEditorPage");

    const view = renderPage(
      <Routes>
        <Route
          path="/platform/marketing/blog/articles/:articleId"
          element={<MarketingBlogArticleEditorPage />}
        />
      </Routes>,
      {
        initialEntries: ["/platform/marketing/blog/articles/art-1"],
        auth: platformAdminAuth,
      },
    );

    assert.match(document.body.textContent ?? "", /627482C4/);
    assert.match(document.body.textContent ?? "", /1f5b6239/);

    const metaTitleInput = view.getByLabelText("Meta título") as HTMLInputElement;
    fireEvent.change(metaTitleInput, { target: { value: "WhatsApp para coordinar limpieza" } });
    await waitFor(() => {
      assert.equal(metaTitleInput.value, "WhatsApp para coordinar limpieza");
      assert.equal(view.queryByText("No se pudo mostrar el editor"), null);
      assert.ok(view.getByLabelText("Meta título"));
      assert.match(document.body.textContent ?? "", /\/60 caracteres/);
    });

    clearActiveTestQueryClients();
  });

  it("typing Meta título or Meta descripción on a v2 draft does not unmount the editor and updates the SEO counter", async () => {
    const detailData = {
      article: articleRow,
      pendingRevision,
      publishedRevision,
    };

    mockMarketingBlogEditorHooks(detailData);

    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { MarketingBlogArticleEditorPage } = await import("./MarketingBlogArticleEditorPage");

    const view = renderPage(
      <Routes>
        <Route
          path="/platform/marketing/blog/articles/:articleId"
          element={<MarketingBlogArticleEditorPage />}
        />
      </Routes>,
      {
        initialEntries: ["/platform/marketing/blog/articles/art-1"],
        auth: platformAdminAuth,
      },
    );

    const metaTitleInput = view.getByLabelText("Meta título") as HTMLInputElement;
    const metaDescriptionInput = view.getByLabelText("Meta descripción") as HTMLTextAreaElement;

    assert.equal(view.queryByText("No se pudo mostrar el editor"), null);

    fireEvent.change(metaTitleInput, { target: { value: "x" } });
    await waitFor(() => {
      assert.ok(view.getByLabelText("Meta título"));
      assert.equal(view.queryByText("No se pudo mostrar el editor"), null);
      assert.match(document.body.textContent ?? "", /\/60 caracteres/);
    });

    fireEvent.change(metaDescriptionInput, { target: { value: "Descripción SEO" } });
    await waitFor(() => {
      assert.equal(metaDescriptionInput.value, "Descripción SEO");
      assert.ok(view.getByLabelText("Meta título"));
    });

    clearActiveTestQueryClients();
  });

  it("loads only the inspected historical revision and displays its full Markdown", async () => {
    const historical = revision({
      id: "rev-historical",
      revisionNumber: 1,
      workflowStatus: "APPROVED",
      bodyMarkdown: "Markdown histórico completo",
    });
    const { bodyMarkdown, ...summary } = historical;
    mockMarketingBlogEditorHooks({
      article: articleRow,
      pendingRevision: revision({ id: articleRow.pendingRevisionId! }),
      publishedRevision,
    }, [summary]);
    const { apiClient } = await import("../../../api/client");
    const loadRevision = mock.method(apiClient, "get", async () => ({ data: { data: historical } }));

    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { MarketingBlogArticleEditorPage } = await import("./MarketingBlogArticleEditorPage");
    const view = renderPage(
      <Routes>
        <Route
          path="/platform/marketing/blog/articles/:articleId"
          element={<MarketingBlogArticleEditorPage />}
        />
      </Routes>,
      {
        initialEntries: ["/platform/marketing/blog/articles/art-1"],
        auth: platformAdminAuth,
      },
    );

    assert.equal(loadRevision.mock.callCount(), 0);
    fireEvent.click(view.getByRole("button", { name: "Inspeccionar" }));
    await waitFor(() => assert.ok(view.getByText(/Inspeccionando v1.*rev-hist/)));
    assert.equal((view.getByLabelText(/Cuerpo/) as HTMLTextAreaElement).value, bodyMarkdown);
    assert.deepEqual(loadRevision.mock.calls.map((call) => call.arguments), [[`platform/marketing/blog/articles/art-1/revisions/${historical.id}`]]);
    clearActiveTestQueryClients();
  });

});