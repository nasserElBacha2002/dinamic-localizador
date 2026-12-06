import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderSanitizedMarkdownPreview } from "./sanitize-markdown-preview";

describe("sanitize markdown preview", () => {
  it("escapes raw HTML and renders basic markdown", () => {
    const html = renderSanitizedMarkdownPreview("**hola** <script>alert(1)</script>");
    assert.match(html, /<strong>hola<\/strong>/);
    assert.equal(html.includes("<script>"), false);
    assert.match(html, /&lt;script&gt;/);
  });
});