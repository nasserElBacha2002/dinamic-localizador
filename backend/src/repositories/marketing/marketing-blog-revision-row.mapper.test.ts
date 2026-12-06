import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeBlogApprovableContentSha256 } from "../../utils/marketing/blog-approvable-content-sha256";
import {
  mapMarketingBlogRevisionRow,
  mapOptionalNvarchar,
} from "./marketing-blog-revision.repository";

describe("marketing blog revision row mapper", () => {
  it("preserves empty string distinct from null", () => {
    assert.equal(mapOptionalNvarchar(""), "");
    assert.equal(mapOptionalNvarchar(null), null);
    const mapped = mapMarketingBlogRevisionRow({
      id: "00000000-0000-0000-0000-000000000001",
      article_id: "00000000-0000-0000-0000-000000000002",
      revision_number: 1,
      workflow_status: "DRAFT",
      title: "T",
      summary: "",
      body_markdown: "body",
      hero_image_object_key: "",
      hero_image_alt: null,
      meta_title: "",
      meta_description: null,
      content_sha256: "a".repeat(64),
      author_user_id: null,
      author_credential_id: null,
      submitted_at: null,
      changes_requested_at: null,
      changes_requested_by_user_id: null,
      changes_request_note: null,
      approved_at: null,
      approved_by_user_id: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    assert.equal(mapped.summary, "");
    assert.equal(mapped.metaTitle, "");
    const digest = computeBlogApprovableContentSha256({
      title: "T",
      summary: "",
      bodyMarkdown: "body",
      heroImageObjectKey: "",
      heroImageAlt: null,
      metaTitle: "",
      metaDescription: null,
    });
    assert.equal(mapped.contentSha256.length, 64);
    assert.notEqual(
      digest,
      computeBlogApprovableContentSha256({
        title: "T",
        summary: null,
        bodyMarkdown: "body",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      }),
    );
  });
});