import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  prepareMarketingBlogArticleBodyMarkdown,
  renderMarketingBlogArticlePageHtml,
} from "./marketing-blog-public-html";
import type { MarketingBlogPublicArticleRevision } from "../../types/marketing-blog";

describe("marketing blog public html", () => {
  it("demotes markdown H1 so the page keeps a single article title", () => {
    assert.equal(
      prepareMarketingBlogArticleBodyMarkdown("# Sección\n\nTexto"),
      "## Sección\n\nTexto",
    );
  });

  it("renders deck, breadcrumbs and article card shell", () => {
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
    assert.match(html, /marketing-blog-article-deck/);
    assert.match(html, /Bajada editorial/);
    assert.match(html, /marketing-blog-article-card/);
    assert.match(html, /marketing-blog-article-breadcrumbs/);
    assert.doesNotMatch(html, /<h1>[^<]*<\/h1>[\s\S]*<h1>/);
    assert.match(
      html,
      /<footer class="site-footer">[\s\S]*<a class="footer-linkedin" href="https:\/\/www\.linkedin\.com\/company\/dinamic-operations\/" target="_blank" rel="noopener noreferrer" aria-label="Seguinos en LinkedIn">[\s\S]*Seguinos en LinkedIn<\/a>/,
    );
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