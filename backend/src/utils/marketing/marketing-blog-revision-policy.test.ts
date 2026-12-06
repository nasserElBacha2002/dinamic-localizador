import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPrivateEditableRevision } from "./marketing-blog-revision-policy";

describe("marketing blog revision policy", () => {
  it("blocks edits to the published revision and APPROVED rows", () => {
    assert.equal(
      isPrivateEditableRevision({
        revisionId: "pub",
        workflowStatus: "APPROVED",
        publishedRevisionId: "pub",
      }),
      false,
    );
    assert.equal(
      isPrivateEditableRevision({
        revisionId: "draft",
        workflowStatus: "DRAFT",
        publishedRevisionId: "pub",
      }),
      true,
    );
    assert.equal(
      isPrivateEditableRevision({
        revisionId: "other-approved",
        workflowStatus: "APPROVED",
        publishedRevisionId: "pub",
      }),
      false,
    );
  });
});