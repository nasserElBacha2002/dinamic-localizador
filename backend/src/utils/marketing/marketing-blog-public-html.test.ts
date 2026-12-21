import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  prepareMarketingBlogArticleBodyMarkdown,
  renderMarketingBlogArticlePageHtml,
  renderMarketingBlogListPageHtml,
} from "./marketing-blog-public-html";
import type { MarketingBlogPublicArticleRevision } from "../../types/marketing-blog";

const article: MarketingBlogPublicArticleRevision = {
  slug: "ejemplo",
  publicationStatus: "PUBLISHED",
  publishedAt: "2025-12-05T12:00:00.000Z",
  publishedContentAt: null,
  revisionNumber: 1,
  title: "Título del artículo",
  summary: "Bajada editorial",
  bodyMarkdown: "## Cuerpo\n\nContenido.",
  heroImageObjectKey: null,
  heroImageAlt: null,
  metaTitle: null,
  metaDescription: null,
};

describe("marketing blog public html", () => {
  it("demotes markdown H1 so the page keeps a single article title", () => {
    assert.equal(
      prepareMarketingBlogArticleBodyMarkdown("# Sección\n\nTexto"),
      "## Sección\n\nTexto",
    );
  });

  it("renders the deck, breadcrumbs and article layout", () => {
    const html = renderMarketingBlogArticlePageHtml({
      article,
      publicOrigin: "http://127.0.0.1:8085",
    });
    assert.match(html, /property="og:image" content="http:\/\/127\.0\.0\.1:8085\/brand\/dinamic-operations-logo\.png"/);
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    const structuredData = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);
    assert.equal(structuredData.headline, article.title);
    assert.equal(structuredData.description, article.summary);
    assert.equal(structuredData.image, "http://127.0.0.1:8085/brand/dinamic-operations-logo.png");
    assert.equal(structuredData.datePublished, article.publishedAt);
    assert.equal(structuredData.dateModified, article.publishedAt);
    assert.equal(structuredData.author.name, "Dinamic Operations");
    assert.equal(structuredData.publisher.logo.url, structuredData.image);
    assert.match(html, /<footer class="site-footer">[\s\S]*<a href="\/preguntas-frecuentes\/">Preguntas frecuentes<\/a>/);
    assert.match(html, /class="blog-lead">Bajada editorial/);
    assert.match(html, /<main class="marketing-blog-public-article">/);
    assert.match(html, /<nav class="blog-breadcrumbs" aria-label="Miga de pan">/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(
      html,
      /<footer class="site-footer">[\s\S]*<a class="footer-linkedin" href="https:\/\/www\.linkedin\.com\/company\/dinamic-operations\/" target="_blank" rel="noopener noreferrer" aria-label="Seguinos en LinkedIn">[\s\S]*Seguinos en LinkedIn<\/a>/,
    );
  });

  it("wraps Markdown tables in a focusable scroll region without changing links", () => {
    const html = renderMarketingBlogArticlePageHtml({
      article: { ...article, bodyMarkdown: "| Recurso | Estado |\n| --- | --- |\n| [Blog](/blog/) | Disponible |" },
      publicOrigin: "https://dinamicoperations.com",
    });
    assert.match(html, /<div class="marketing-blog-table-scroll" role="region" aria-label="Tabla" tabindex="0"><table>/);
    assert.match(html, /<td><a href="\/blog\/" rel="noopener noreferrer">Blog<\/a><\/td>/);
    assert.match(html, /<\/table><\/div>/);
  });

  it("renders only existing thumbnails and preserves page 2 navigation", () => {
    const html = renderMarketingBlogListPageHtml({
      publicOrigin: "https://dinamicoperations.com",
      items: [article, { ...article, slug: "con-foto", heroImageObjectKey: "foto", heroImageAlt: "Foto" }],
      total: 22,
      page: 2,
      pageSize: 12,
      buildImageUrl: (key) => `/api/public/marketing/blog/media?objectKey=${key}`,
    });
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.equal(html.match(/class="marketing-blog-public-card-image"/g)?.length, 1);
    assert.match(html, /objectKey=foto" alt="Foto" loading="lazy"/);
    assert.match(html, /<link rel="canonical" href="https:\/\/dinamicoperations.com\/blog\/\?page=2"/);
    assert.match(html, /<a class="blog-ghost" rel="prev" href="https:\/\/dinamicoperations.com\/blog\/">Anterior/);
    assert.match(html, /aria-current="page">2<\/span>/);
    assert.doesNotMatch(html, /rel="next"/);
  });

  it("incluye banner de cookies compartido y preferencias en el pie", () => {
    const article: MarketingBlogPublicArticleRevision = {
      slug: "cookies",
      publicationStatus: "PUBLISHED",
      publishedAt: "2025-12-05T12:00:00.000Z",
      publishedContentAt: null,
      revisionNumber: 1,
      title: "Cookies",
      summary: null,
      bodyMarkdown: "Texto",
      heroImageObjectKey: null,
      heroImageAlt: null,
      metaTitle: null,
      metaDescription: null,
    };
    const html = renderMarketingBlogArticlePageHtml({
      article,
      publicOrigin: "https://dinamicoperations.com",
    });
    assert.match(html, /\/marketing\/cookie-consent\.js/);
    assert.match(html, /data-cookie-preferences/);
    assert.match(html, /Preferencias de cookies/);
  });
});