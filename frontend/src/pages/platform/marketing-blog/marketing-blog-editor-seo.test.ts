import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketingBlogContentInput } from "../../../types/marketing-blog";
import {
  countMarketingBlogPublicSeoTitleLength,
  marketingBlogPublicSeoTitleDescription,
  resolveMarketingBlogPublicSeoTitle,
} from "./marketing-blog-editor-seo";

const content = (overrides: Partial<MarketingBlogContentInput> = {}): MarketingBlogContentInput => ({
  title: "Título del artículo",
  summary: null,
  bodyMarkdown: "cuerpo",
  heroImageObjectKey: null,
  heroImageAlt: null,
  metaTitle: null,
  metaDescription: null,
  ...overrides,
});

describe("marketing-blog-editor-seo", () => {
  it("prefers meta título for the public title", () => {
    assert.equal(
      resolveMarketingBlogPublicSeoTitle(content({ metaTitle: " Meta corto " })),
      "Meta corto",
    );
  });

  it("coerces non-string meta fields without throwing", () => {
    const weird = content({
      metaTitle: 12 as unknown as string,
      title: null as unknown as string,
    });
    assert.doesNotThrow(() => countMarketingBlogPublicSeoTitleLength(weird));
    assert.match(marketingBlogPublicSeoTitleDescription(weird), /\/60 caracteres/);
  });

  it("counts graphemes including the brand suffix", () => {
    const length = countMarketingBlogPublicSeoTitleLength(content({ metaTitle: "x" }));
    assert.equal(length, Array.from("x | Dinamic Operations").length);
  });
});