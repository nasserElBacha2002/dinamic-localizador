import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Connect, Plugin } from "vite";
import { EDITORIAL_INDEX_PATH, editorialPages, editorialPath } from "../src/content/editorial";
import { appendEditorialSitemap, buildEditorialIndex, buildEditorialPage, EDITORIAL_STYLES_PATH } from "./editorial-html";

import { blogFontPaths, buildBlogStyles, readBlogFont } from "./blog-styles";

const editorialNamespace = /^\/(?:soluciones|casos-de-uso|recursos)(?:\/|$)/;

export function editorialPrerenderPlugin(): Plugin {
  let root: string;
  let publicDir: string;
  const pages = new Map([
    [EDITORIAL_INDEX_PATH, buildEditorialIndex()],
    ...editorialPages.map((page) => [editorialPath(page), buildEditorialPage(page)] as const),
  ]);

  const sitemapPages = () =>
    appendEditorialSitemap(readFileSync(resolve(publicDir, "sitemap-pages.xml"), "utf8"));
  const sitemapIndex = () => readFileSync(resolve(publicDir, "sitemap.xml"), "utf8");
  const stylesheet = () => [
    readFileSync(resolve(root, "src/brand/marketing-tokens.css"), "utf8"),
    buildBlogStyles(root),
    readFileSync(resolve(root, "src/styles/editorial.css"), "utf8"),
  ].join("\n");

  const serve: Connect.NextHandleFunction = (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();

    const url = req.url ?? "";
    const queryStart = url.indexOf("?");
    const path = queryStart === -1 ? url : url.slice(0, queryStart);
    const query = queryStart === -1 ? "" : url.slice(queryStart);
    if (blogFontPaths.includes(path)) {
      res.setHeader("Content-Type", "font/woff2");
      res.end(readBlogFont(root, path));
      return;
    }
    if (
      path === EDITORIAL_STYLES_PATH ||
      path === "/sitemap.xml" ||
      path === "/sitemap-pages.xml"
    ) {
      const isStylesheet = path === EDITORIAL_STYLES_PATH;
      res.setHeader("Content-Type", isStylesheet ? "text/css; charset=utf-8" : "application/xml; charset=utf-8");
      if (isStylesheet) {
        res.end(stylesheet());
        return;
      }
      res.end(path === "/sitemap.xml" ? sitemapIndex() : sitemapPages());
      return;
    }
    if (!editorialNamespace.test(path)) return next();

    const html = pages.get(path);
    if (html) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(html);
      return;
    }
    if (pages.has(`${path}/`)) {
      res.writeHead(301, { Location: `${path}/${query}` });
      res.end();
      return;
    }
    res.writeHead(404, { "X-Robots-Tag": "noindex, nofollow" });
    res.end("Página no encontrada");
  };

  return {
    name: "editorial-prerender",
    configResolved(config) {
      root = config.root;
      publicDir = config.publicDir;
    },
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      // Preview reads the built artifacts. Only handle redirects and misses
      // here so Vite cannot turn an unpublished editorial URL into the Home.
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        if (pages.has(path) || !editorialNamespace.test(path)) return next();
        serve(req, res, next);
      });
    },
    generateBundle() {
      for (const [path, source] of pages) {
        this.emitFile({ type: "asset", fileName: `${path.slice(1)}index.html`, source });
      }
      this.emitFile({ type: "asset", fileName: EDITORIAL_STYLES_PATH.slice(1), source: stylesheet() });
      for (const path of blogFontPaths) {
        this.emitFile({ type: "asset", fileName: path.slice(1), source: readBlogFont(root, path) });
      }
      this.emitFile({ type: "asset", fileName: "sitemap-pages.xml", source: sitemapPages() });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapIndex() });
    },
  };
}
