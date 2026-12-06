import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  renderMarketingBlogMarkdownToSafeHtml,
  sanitizeMarketingBlogHref,
} from "./marketing-blog-markdown.ts";

describe("marketing blog markdown", () => {
  it("renders headings, lists, links and code blocks safely", () => {
    const html = renderMarketingBlogMarkdownToSafeHtml(
      `# Título\n\n## Sub\n\n- uno\n- dos\n\n1. a\n2. b\n\n[ok](https://example.com)\n\n\`\`\`\nconst x = 1;\n\`\`\``,
    );
    assert.match(html, /<h1>Título<\/h1>/);
    assert.match(html, /<h2>Sub<\/h2>/);
    assert.match(html, /<ul>/);
    assert.match(html, /<ol>/);
    assert.match(html, /<pre><code>/);
    assert.match(html, /href="https:\/\/example\.com"/);
  });

  it("strips unsafe HTML and javascript URLs", () => {
    const html = renderMarketingBlogMarkdownToSafeHtml(
      `<script>alert(1)</script>\n\n[javascript](javascript:alert(1))`,
    );
    assert.doesNotMatch(html, /<script/);
    assert.doesNotMatch(html, /javascript:/);
    assert.equal(sanitizeMarketingBlogHref("javascript:alert(1)"), null);
    assert.equal(sanitizeMarketingBlogHref("/blog/post"), "/blog/post");
    assert.equal(sanitizeMarketingBlogHref("https://evil.com\\@trusted.com"), null);
  });

  it("preserves inline code literals and avoids placeholder collisions", () => {
    const html = renderMarketingBlogMarkdownToSafeHtml(
      "Use `@@CODE_0@@` and `**not bold**` in prose.",
    );
    assert.match(html, /<code>@@CODE_0@@<\/code>/);
    assert.match(html, /<code>\*\*not bold\*\*<\/code>/);
    assert.doesNotMatch(html, /<strong>not bold<\/strong>/);
  });

  it("handles escaped markdown and control characters safely", () => {
    const html = renderMarketingBlogMarkdownToSafeHtml(
      "Hola\\*mundo\\*\n\n[ok](https://example.com/path)\n\n\\[no link\\](javascript:alert(1))",
    );
    assert.match(html, /Hola\*mundo\*/);
    assert.match(html, /href="https:\/\/example\.com\/path"/);
    assert.doesNotMatch(html, /href="javascript:/);
  });
});