import { setupDomEnvironment } from "../../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, it, mock } from "node:test";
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

describe("MarketingBlogArticleEditorPage", () => {
  it("typing Meta título or Meta descripción on a v2 draft does not unmount the editor and updates the SEO counter", async () => {
    const detailData = {
      article: articleRow,
      pendingRevision,
      publishedRevision,
    };

    mock.module("../../../hooks/useMarketingBlog", {
      namedExports: {
        useMarketingBlogCapabilities: () => ({
          data: { isPublisher: true },
          isLoading: false,
        }),
        useMarketingBlogArticle: () => ({
          data: detailData,
          isLoading: false,
          isError: false,
          error: null,
          refetch: async () => ({ data: detailData, isError: false, error: null }),
        }),
        useMarketingBlogActionLogs: () => ({
          data: { items: [], total: 0 },
          isLoading: false,
        }),
        useMarketingBlogRevisions: () => ({
          data: { items: [publishedRevision], total: 1 },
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

    const { renderPage, clearActiveTestQueryClients } = await import("../../../test/render-page");
    const { MarketingBlogArticleEditorPage } = await import("./MarketingBlogArticleEditorPage");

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
});