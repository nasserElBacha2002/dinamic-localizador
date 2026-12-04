import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canonicalizeBlogApprovableContent,
  computeBlogApprovableContentSha256,
} from "./blog-approvable-content-sha256";

describe("blog approvable content sha256", () => {
  it("distinguishes null from empty string in canonical JSON", () => {
    const withNull = canonicalizeBlogApprovableContent({
      title: "T",
      summary: null,
      bodyMarkdown: "b",
      heroImageObjectKey: null,
      heroImageAlt: null,
      metaTitle: null,
      metaDescription: null,
    });
    const withEmpty = canonicalizeBlogApprovableContent({
      title: "T",
      summary: "",
      bodyMarkdown: "b",
      heroImageObjectKey: "",
      heroImageAlt: "",
      metaTitle: "",
      metaDescription: "",
    });
    assert.notEqual(withNull, withEmpty);
    assert.notEqual(
      computeBlogApprovableContentSha256({
        title: "T",
        summary: null,
        bodyMarkdown: "b",
        heroImageObjectKey: null,
        heroImageAlt: null,
        metaTitle: null,
        metaDescription: null,
      }),
      computeBlogApprovableContentSha256({
        title: "T",
        summary: "",
        bodyMarkdown: "b",
        heroImageObjectKey: "",
        heroImageAlt: "",
        metaTitle: "",
        metaDescription: "",
      }),
    );
  });
});