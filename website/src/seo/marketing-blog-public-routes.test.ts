import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";
import postcss from "postcss";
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

  it("applies the generated primary button styles to demo links inside article strong tags", () => {
    const window = new Window();
    const document = window.document;
    document.body.className = "marketing-blog-public";
    document.body.innerHTML = `<main><div class="marketing-blog-markdown-body"><p><strong>
      <a href="/#solicitar-demo">Pedí una demo</a>
      <a href="https://dinamicoperations.com/#solicitar-demo">Pedí una demo</a>
      <a href="https://www.dinamicoperations.com/#solicitar-demo">Pedí una demo</a>
      <a href="https://example.com/#solicitar-demo">Otro enlace</a>
    </strong></p></div></main>`;
    const css = postcss.parse([
      buildBlogStyles(websiteRoot),
      readFileSync(join(websiteRoot, "src/styles/editorial.css"), "utf8"),
    ].join("\n"));

    const stylesFor = (link: Element, state = "") => {
      const declarations = new Map<string, string>();
      css.walkRules((rule) => {
        const matches = rule.selectors.some((selector) => {
          if (!state) return !selector.includes(":hover") && link.matches(selector);
          return selector.endsWith(state) && link.matches(selector.slice(0, -state.length));
        });
        if (!matches) return;
        rule.walkDecls((declaration) => { declarations.set(declaration.prop, declaration.value); });
      });
      return declarations;
    };

    const links = document.querySelectorAll("strong a");
    for (const link of Array.from(links).slice(0, 3)) {
      const styles = stylesFor(link);
      assert.equal(styles.get("display"), "inline-flex");
      assert.equal(styles.get("background"), "var(--m-brand)");
      assert.equal(styles.get("font"), "inherit");
      assert.equal(styles.get("font-weight"), "600");
      assert.equal(styles.get("color"), "var(--m-ink)");
      assert.equal(styles.get("min-height"), "44px");
      assert.equal(stylesFor(link, ":hover").get("text-decoration"), "underline");
    }
    assert.equal(stylesFor(links[3]).has("min-height"), false);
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