import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMarketingBlogSitemapEntries,
  renderMarketingBlogSitemapXml,
} from "./marketing-blog-sitemap";

describe("marketing blog sitemap", () => {
  it("includes blog index and published article URLs with lastmod", () => {
    const entries = buildMarketingBlogSitemapEntries({
      publicOrigin: "https://dinamicoperations.com",
      articles: [
        {
          slug: "post-a",
          publishedAt: "2026-12-01T10:00:00.000Z",
          publishedContentAt: "2026-12-02T11:00:00.000Z",
        },
      ],
    });
    const xml = renderMarketingBlogSitemapXml(entries);
    assert.match(xml, /<loc>https:\/\/dinamicoperations\.com\/blog\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/dinamicoperations\.com\/blog\/post-a\/<\/loc>/);
    assert.match(xml, /<lastmod>2026-12-02<\/lastmod>/);
    assert.doesNotMatch(xml, /draft/);
  });

  it("escapes XML special characters in loc", () => {
    const xml = renderMarketingBlogSitemapXml([
      { loc: "https://example.com/blog/a&b/", lastmod: null },
    ]);
    assert.match(xml, /a&amp;b/);
  });
});