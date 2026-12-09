import type { MarketingBlogPublicArticleRevision } from "../../types/marketing-blog";
import { renderMarketingBlogMarkdownToSafeHtml } from "./marketing-blog-markdown";
import {
  buildMarketingBlogCookieConsentScriptTag,
  buildMarketingBlogPublicHeadExtras,
} from "./marketing-blog-public-analytics";
const EDITORIAL_STYLES_PATH = "/marketing/editorial.css";
const BRAND_LOGO = "/brand/dinamic-operations-logo.png";
const BRAND_FAVICON = "/brand/dinamic-operations-favicon.png";

export const PUBLIC_MARKETING_BLOG_CACHE_CONTROL = "private, no-cache, must-revalidate";
export const PUBLIC_MARKETING_BLOG_NOT_FOUND_CACHE_CONTROL = "no-store";

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const formatPublishedDate = (value: string | null): string => {
  if (!value) {
    return "";
  }
  return new Date(value).toLocaleDateString("es-AR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

/** Public article shell already renders the title as the page H1. */
export const prepareMarketingBlogArticleBodyMarkdown = (markdown: string): string =>
  markdown.replace(/^#\s+/gm, "## ");

const demoCta = (): string =>
  `<a class="cta" href="/#solicitar-demo">Solicitar una demo</a>`;

const siteHeader = (): string => `
  <header class="site-header">
    <div class="frame header-inner">
      <a href="/" aria-label="Inicio Dinamic Operations"><img src="${BRAND_LOGO}" alt="Dinamic Operations" width="480" height="150"></a>
      <nav aria-label="Navegación principal">
        <a href="/blog/">Blog</a>
        ${demoCta()}
      </nav>
    </div>
  </header>`;

const LINKEDIN_COMPANY_URL = "https://www.linkedin.com/company/dinamic-operations/";
const LINKEDIN_FOLLOW_LABEL = "Seguinos en LinkedIn";
const LINKEDIN_ICON_PATH =
  "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z";

const siteFooter = (): string => `
  <footer class="site-footer">
    <nav class="frame footer-inner" aria-label="Enlaces del sitio">
      <a href="/">Inicio</a>
      <a href="/recursos/">Recursos</a>
      <a href="/blog/">Blog</a>
      <a href="/privacidad/">Política de privacidad</a>
      <button type="button" class="cookie-preferences" data-cookie-preferences>Preferencias de cookies</button>
      <a href="/#solicitar-demo">Solicitar una demo</a>
      <a class="footer-linkedin" href="${LINKEDIN_COMPANY_URL}" target="_blank" rel="noopener noreferrer" aria-label="${LINKEDIN_FOLLOW_LABEL}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="currentColor" d="${LINKEDIN_ICON_PATH}"></path></svg>${LINKEDIN_FOLLOW_LABEL}</a>
    </nav>
  </footer>`;

const pageShell = (input: {
  title: string;
  description: string;
  canonicalUrl: string;
  headExtras?: string;
  cspNonce?: string | null;
  ogType: string;
  ogImage?: string | null;
  body: string;
  jsonLd?: Record<string, unknown>;
}): string => {
  const socialTitle = `${input.title} | Dinamic Operations`;
  const jsonLdNonce = input.cspNonce?.trim()
    ? ` nonce="${escapeHtml(input.cspNonce.trim())}"`
    : "";
  const jsonLd = input.jsonLd
    ? `<script type="application/ld+json"${jsonLdNonce}>${JSON.stringify(input.jsonLd).replace(/</g, "\\u003c")}</script>`
    : "";
  const ogImage = input.ogImage
    ? `<meta property="og:image" content="${escapeHtml(input.ogImage)}" />`
    : "";

  return `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(socialTitle)}</title>
  <meta name="description" content="${escapeHtml(input.description)}" />
  <link rel="canonical" href="${escapeHtml(input.canonicalUrl)}" />
  <link rel="icon" href="${BRAND_FAVICON}">
  <link rel="stylesheet" href="${EDITORIAL_STYLES_PATH}" />
  ${buildMarketingBlogPublicHeadExtras({ cspNonce: input.cspNonce })}
  ${input.headExtras ?? ""}
  <meta property="og:type" content="${escapeHtml(input.ogType)}" />
  <meta property="og:title" content="${escapeHtml(input.title)}" />
  <meta property="og:description" content="${escapeHtml(input.description)}" />
  <meta property="og:url" content="${escapeHtml(input.canonicalUrl)}" />
  ${ogImage}
  <meta name="twitter:card" content="summary_large_image" />
  ${jsonLd}
</head>
<body class="marketing-root editorial marketing-blog-public">
  ${siteHeader()}
  ${input.body}
  ${siteFooter()}
  ${buildMarketingBlogCookieConsentScriptTag()}
</body>
</html>`;
};

export const buildMarketingBlogListCanonicalUrl = (publicOrigin: string, page: number): string => {
  const base = `${publicOrigin}/blog/`;
  return page <= 1 ? base : `${base}?page=${page}`;
};

export const resolveMarketingBlogPublicListPage = (input: {
  total: number;
  page: number;
  pageSize: number;
}): { page: number; totalPages: number } => {
  const totalPages = Math.max(1, Math.ceil(input.total / input.pageSize));
  if (input.total === 0) {
    return { page: 1, totalPages: 1 };
  }
  if (input.page > totalPages) {
    throw new Error("MARKETING_BLOG_PUBLIC_PAGE_OUT_OF_RANGE");
  }
  return { page: input.page, totalPages };
};

export const buildMarketingBlogArticleStructuredData = (
  article: MarketingBlogPublicArticleRevision,
  canonicalUrl: string,
): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "Article",
  headline: article.title,
  description: article.metaDescription ?? article.summary ?? article.title,
  datePublished: article.publishedAt ?? undefined,
  dateModified: article.publishedContentAt ?? article.publishedAt ?? undefined,
  mainEntityOfPage: canonicalUrl,
});

export const renderMarketingBlogArticlePageHtml = (input: {
  article: MarketingBlogPublicArticleRevision;
  publicOrigin: string;
  imageUrl?: string | null;
  cspNonce?: string | null;
}): string => {
  const { article } = input;
  const canonicalUrl = `${input.publicOrigin}/blog/${encodeURIComponent(article.slug)}/`;
  const title = article.metaTitle?.trim() || article.title;
  const description =
    article.metaDescription?.trim() || article.summary?.trim() || article.title;
  const summary = article.summary?.trim() ?? "";
  const bodyHtml = renderMarketingBlogMarkdownToSafeHtml(
    prepareMarketingBlogArticleBodyMarkdown(article.bodyMarkdown),
  );

  const heroBlock =
    input.imageUrl && article.heroImageAlt
      ? `<figure class="marketing-blog-public-hero"><img src="${escapeHtml(input.imageUrl)}" alt="${escapeHtml(article.heroImageAlt)}" loading="lazy" width="1200" height="630" /></figure>`
      : input.imageUrl
        ? `<figure class="marketing-blog-public-hero"><img src="${escapeHtml(input.imageUrl)}" alt="" loading="lazy" width="1200" height="630" /></figure>`
        : "";

  const updatedLine =
    article.publishedContentAt && article.publishedContentAt !== article.publishedAt
      ? ` · Actualizado ${escapeHtml(formatPublishedDate(article.publishedContentAt))}`
      : "";
  const publishedLine = article.publishedAt
    ? `<p class="marketing-blog-article-meta"><time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(formatPublishedDate(article.publishedAt))}</time>${updatedLine}</p>`
    : "";

  const body = `
  <main class="frame marketing-blog-public-article">
    <nav class="breadcrumbs marketing-blog-article-breadcrumbs" aria-label="Miga de pan">
      <a href="/blog/">Blog</a>
      <span aria-hidden="true">/</span>
      <span>${escapeHtml(article.title)}</span>
    </nav>
    <article class="marketing-blog-article-card">
      <header class="marketing-blog-article-header">
        <p class="marketing-blog-article-eyebrow">Artículo</p>
        <h1 class="marketing-blog-article-title">${escapeHtml(article.title)}</h1>
        ${summary ? `<p class="marketing-blog-article-deck">${escapeHtml(summary)}</p>` : ""}
        ${publishedLine}
      </header>
      ${heroBlock}
      <div class="marketing-blog-markdown-body">${bodyHtml}</div>
    </article>
  </main>`;

  return pageShell({
    title,
    description,
    canonicalUrl,
    cspNonce: input.cspNonce,
    ogType: "article",
    ogImage: input.imageUrl ?? null,
    jsonLd: buildMarketingBlogArticleStructuredData(article, canonicalUrl),
    body,
  });
};

const renderPaginationNav = (input: {
  publicOrigin: string;
  page: number;
  totalPages: number;
}): string => {
  if (input.totalPages <= 1) {
    return "";
  }
  const parts: string[] = ['<nav class="marketing-blog-public-pagination" aria-label="Paginación">'];
  if (input.page > 1) {
    const prev = input.page - 1;
    const href = prev <= 1 ? `${input.publicOrigin}/blog/` : `${input.publicOrigin}/blog/?page=${prev}`;
    parts.push(`<a rel="prev" href="${escapeHtml(href)}">Anterior</a>`);
  }
  for (let p = 1; p <= input.totalPages; p += 1) {
    const href = p <= 1 ? `${input.publicOrigin}/blog/` : `${input.publicOrigin}/blog/?page=${p}`;
    if (p === input.page) {
      parts.push(`<span aria-current="page">${p}</span>`);
    } else {
      parts.push(`<a href="${escapeHtml(href)}">${p}</a>`);
    }
  }
  if (input.page < input.totalPages) {
    const next = input.page + 1;
    parts.push(
      `<a rel="next" href="${escapeHtml(`${input.publicOrigin}/blog/?page=${next}`)}">Siguiente</a>`,
    );
  }
  parts.push("</nav>");
  return parts.join("\n");
};

export const renderMarketingBlogListPageHtml = (input: {
  publicOrigin: string;
  items: MarketingBlogPublicArticleRevision[];
  total: number;
  page: number;
  pageSize: number;
  buildImageUrl: (objectKey: string) => string;
  cspNonce?: string | null;
}): string => {
  const { totalPages } = resolveMarketingBlogPublicListPage({
    total: input.total,
    page: input.page,
    pageSize: input.pageSize,
  });
  const canonicalUrl = buildMarketingBlogListCanonicalUrl(input.publicOrigin, input.page);

  const listItems = input.items
    .map((item) => {
      const href = `/blog/${encodeURIComponent(item.slug)}/`;
      const summary = item.summary?.trim() || "";
      const date = formatPublishedDate(item.publishedAt);
      const image =
        item.heroImageObjectKey?.trim()
          ? `<img class="marketing-blog-public-card-image" src="${escapeHtml(input.buildImageUrl(item.heroImageObjectKey.trim()))}" alt="${escapeHtml(item.heroImageAlt ?? "")}" loading="lazy" />`
          : "";
      return `<li class="marketing-blog-public-card">${image}<div><a href="${escapeHtml(href)}"><strong>${escapeHtml(item.title)}</strong></a>${date ? `<p class="marketing-blog-public-date">${escapeHtml(date)}</p>` : ""}${summary ? `<p>${escapeHtml(summary)}</p>` : ""}</div></li>`;
    })
    .join("\n");

  const prev =
    input.page > 1
      ? `<link rel="prev" href="${escapeHtml(buildMarketingBlogListCanonicalUrl(input.publicOrigin, input.page - 1))}" />`
      : "";
  const next =
    input.page < totalPages
      ? `<link rel="next" href="${escapeHtml(buildMarketingBlogListCanonicalUrl(input.publicOrigin, input.page + 1))}" />`
      : "";

  const body = `
  <main class="frame marketing-blog-public-list">
    <header class="hero index-hero">
      <h1>Blog</h1>
      <p class="lead">Artículos sobre gestión operativa y control de asistencia.</p>
    </header>
    <ul class="cards marketing-blog-public-cards">${listItems || "<li><p>No hay artículos publicados.</p></li>"}</ul>
    ${renderPaginationNav({ publicOrigin: input.publicOrigin, page: input.page, totalPages })}
  </main>`;

  return pageShell({
    title: "Blog",
    description:
      "Artículos y recursos sobre gestión operativa y control de asistencia con Dinamic Operations.",
    canonicalUrl,
    headExtras: `${prev}\n  ${next}`,
    cspNonce: input.cspNonce,
    ogType: "website",
    ogImage: `${input.publicOrigin}${BRAND_LOGO}`,
    body,
  });
};