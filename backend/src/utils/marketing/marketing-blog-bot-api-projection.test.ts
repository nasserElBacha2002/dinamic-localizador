import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketingBlogArticle } from "../../types/marketing-blog";
import { toMarketingBlogBotArticleView } from "./marketing-blog-bot-api-projection";

const baseArticle = (): MarketingBlogArticle => ({
  id: "a0000000-0000-4000-8000-000000000001",
  slug: "demo",
  publicationStatus: "PUBLISHED",
  publishedRevisionId: "b0000000-0000-4000-8000-000000000002",
  pendingRevisionId: "c0000000-0000-4000-8000-000000000003",
  publishedAt: "2026-01-01T00:00:00.000Z",
  publishedContentAt: null,
  unpublishedAt: null,
  archivedAt: null,
  slugLocked: true,
  createdByUserId: null,
  createdByCredentialId: "d0000000-0000-4000-8000-000000000004",
  createdByIntegrationIdentityId: "e0000000-0000-4000-8000-000000000005",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

describe("marketing blog bot article projection", () => {
  it("F78 — uses only authorized revision ids (no internal pointer fallback)", () => {
    const article = baseArticle();
    const view = toMarketingBlogBotArticleView(article, {
      pendingRevisionId: null,
      publishedRevisionId: "b0000000-0000-4000-8000-000000000002",
    });
    assert.equal(view.pendingRevisionId, null);
    assert.equal(view.publishedRevisionId, "b0000000-0000-4000-8000-000000000002");
    assert.notEqual(view.pendingRevisionId, article.pendingRevisionId);
  });
});