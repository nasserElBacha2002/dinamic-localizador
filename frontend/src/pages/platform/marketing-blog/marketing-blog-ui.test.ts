import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketingBlogContentInput } from "../../../types/marketing-blog";
import {
  blockReasonIfDirty,
  canApproveAndPublish,
  canArchiveArticle,
  canSubmitToReview,
  credentialStatusLabel,
  hasUnsavedDraftChanges,
  isStaleRevisionError,
  marketingBlogContentEquals,
} from "./marketing-blog-ui";

const sample = (body: string): MarketingBlogContentInput => ({
  title: "T",
  summary: null,
  bodyMarkdown: body,
  heroImageObjectKey: null,
  heroImageAlt: null,
  metaTitle: null,
  metaDescription: null,
});

const editorialOk = {
  isDirty: false,
  isMutationPending: false,
  remoteConflict: false,
  inspectedMatchesLive: true,
  article: { publicationStatus: "DRAFT" } as never,
  inspectedWorkflowStatus: "PENDING_REVIEW" as const,
};

describe("marketing blog ui helpers", () => {
  it("allows publish only for publisher on pending review with aligned snapshot", () => {
    assert.equal(
      canApproveAndPublish({
        ...editorialOk,
        isPublisher: true,
      }),
      true,
    );
    assert.equal(
      canApproveAndPublish({
        ...editorialOk,
        isPublisher: true,
        isDirty: true,
      }),
      false,
    );
    assert.equal(
      canApproveAndPublish({
        ...editorialOk,
        isPublisher: true,
        inspectedWorkflowStatus: "DRAFT",
      }),
      false,
    );
  });

  it("detects stale revision error codes", () => {
    assert.equal(isStaleRevisionError("MARKETING_BLOG_STALE_REVISION"), true);
    assert.equal(isStaleRevisionError("MARKETING_BLOG_OBSOLETE_REVISION"), true);
    assert.equal(isStaleRevisionError("FORBIDDEN"), false);
  });

  it("blocks workflow when draft is dirty", () => {
    assert.equal(blockReasonIfDirty(true), "Guardá el borrador antes de continuar.");
    assert.equal(
      canSubmitToReview({
        ...editorialOk,
        inspectedWorkflowStatus: "DRAFT",
        isDirty: true,
      }),
      false,
    );
  });

  it("tracks content equality for unsaved changes", () => {
    const base = sample("uno");
    assert.equal(marketingBlogContentEquals(base, sample("uno")), true);
    assert.equal(hasUnsavedDraftChanges(sample("dos"), base), true);
  });

  it("maps credential status labels", () => {
    assert.equal(credentialStatusLabel.ACTIVE, "Activa");
    assert.equal(credentialStatusLabel.EXPIRED, "Expirada");
    assert.equal(credentialStatusLabel.REVOKED, "Revocada");
  });

  it("does not offer archive when article is already archived", () => {
    assert.equal(
      canArchiveArticle({
        isPublisher: true,
        isMutationPending: false,
        article: { publicationStatus: "ARCHIVED" } as never,
      }),
      false,
    );
  });
});