import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { blogFontPaths, buildBlogStyles, readBlogFont } from "../../vite-plugins/blog-styles";

const websiteRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const repoRoot = join(websiteRoot, "..");

describe("marketing blog public surface", () => {
  it("editorial stylesheet includes blog public rules", () => {
    const css = readFileSync(join(websiteRoot, "src/styles/editorial.css"), "utf8");
    assert.match(css, /\.marketing-blog-public-cards/);
    assert.match(css, /\.marketing-blog-markdown-body/);
    assert.match(css, /min-width: 44px;\s*min-height: 44px/);
    assert.match(css, /\.marketing-blog-table-scroll[\s\S]*overflow-x: auto/);
  });

  it("scopes reused landing styles to the blog and resolves same-origin Inter assets", () => {
    const css = buildBlogStyles(websiteRoot);
    assert.match(css, /\.marketing-blog-public main \.blog-frame \{\s*width: min\(100% - 2rem, var\(--m-max-width\)\)/);
    assert.match(css, /\.marketing-blog-public main \.blog-card \{[\s\S]*box-shadow: var\(--m-shadow-soft\)/);
    for (const path of blogFontPaths) {
      assert.ok(css.includes(`url("${path}")`));
      assert.equal(readBlogFont(websiteRoot, path).subarray(0, 4).toString(), "wOF2");
    }
  });

  it("apex nginx templates proxy blog HTML and public API to backend", (t) => {
    const templatePath = join(repoRoot, "deploy/nginx.dinamicoperations.com.conf.template");
    if (!existsSync(templatePath)) {
      t.skip("deploy/ not present");
      return;
    }
    const template = readFileSync(templatePath, "utf8");
    assert.match(template, /location \^~ \/api\/public\/marketing\/blog\//);
    assert.match(template, /location \^~ \/blog\//);
    assert.match(template, /location \^~ \/api\/public\/marketing\/blog\//);
    assert.match(template, /proxy_pass http:\/\/127\.0\.0\.1:\$\{BACKEND_HOST_PORT\}/);
    assert.match(template, /location = \/blog \{/);
  });
});