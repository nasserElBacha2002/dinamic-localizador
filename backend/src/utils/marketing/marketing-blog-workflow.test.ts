import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import type { MarketingBlogArticle } from "../../types/marketing-blog";
import {
  assertMarketingBlogAllowsNewDraftAfterLive,
  assertMarketingBlogArticleAllowsEditorial,
  assertMarketingBlogRevisionScopedAuditAction,
} from "./marketing-blog-workflow";

const article = (overrides: Partial<MarketingBlogArticle>): MarketingBlogArticle => ({
  id: "a1",
  slug: "slug",
  publicationStatus: "DRAFT",
  publishedRevisionId: null,
  pendingRevisionId: null,
  publishedAt: null,
  publishedContentAt: null,
  unpublishedAt: null,
  archivedAt: null,
  slugLocked: false,
  createdByUserId: "u1",
  createdByCredentialId: null,
  createdAt: "2020-01-01T00:00:00.000Z",
  updatedAt: "2020-01-01T00:00:00.000Z",
  ...overrides,
});

describe("marketing blog workflow guards", () => {
  it("blocks editorial operations on archived articles (F23)", () => {
    assert.throws(
      () => assertMarketingBlogArticleAllowsEditorial(article({ publicationStatus: "ARCHIVED" })),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "MARKETING_BLOG_INVALID_TRANSITION");
        return true;
      },
    );
  });

  it("blocks new draft when a pending revision exists (F24)", () => {
    assert.throws(
      () =>
        assertMarketingBlogAllowsNewDraftAfterLive(
          article({
            publicationStatus: "PUBLISHED",
            publishedRevisionId: "r-live",
            pendingRevisionId: "r-pending",
          }),
        ),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "MARKETING_BLOG_PENDING_REVISION_EXISTS");
        return true;
      },
    );
  });

  it("requires revision_id on revision-scoped audit actions (F30)", () => {
    assert.throws(
      () =>
        assertMarketingBlogRevisionScopedAuditAction({
          action: "REVISION_APPROVED",
          revisionId: null,
        }),
      /requires revision_id/,
    );
  });
});