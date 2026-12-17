import type { MarketingBlogPublicArticleRevision } from "../../types/marketing-blog";
import { renderMarketingBlogMarkdownToSafeHtml } from "./marketing-blog-markdown";
import {
  buildMarketingBlogCookieConsentScriptTag,
  buildMarketingBlogPublicHeadExtras,
} from "./marketing-blog-public-analytics";
const EDITORIAL_STYLES_PATH = "/marketing/editorial.css";
const BRAND_LOGO = "/brand/dinamic-operations-logo.png";
const BRAND_NAME = "Dinamic Operations";
const BLOG_DESCRIPTION =
  "Guías y situaciones reales para coordinar personal, cobertura y reemplazos en limpieza, seguridad, mantenimiento y facility management.";

const attendance = ["/soluciones/control-de-asistencia/", "Control de asistencia"] as const;
const replacements = ["/soluciones/gestion-de-ausencias-y-reemplazos/", "Gestión de ausencias y reemplazos"] as const;
const scheduling = ["/soluciones/planificacion-de-turnos-y-servicios/", "Planificación de turnos y servicios"] as const;
const supervision = ["/soluciones/supervision-de-operaciones/", "Supervisión de operaciones"] as const;
const security = ["/casos-de-uso/gestion-de-empresas-de-seguridad-privada/", "Gestión de empresas de seguridad privada"] as const;
const articleSolutions: Record<string, { solution: readonly [string, string]; cleaning?: boolean }> = {
  "grupo-de-whatsapp-para-coordinar-personal-de-limpieza": {
    solution: ["/soluciones/control-de-asistencia-por-whatsapp/", "Control de asistencia por WhatsApp"],
    cleaning: true,
  },
  "reporte-de-servicio-de-limpieza-cuando-hubo-una-ausencia": {
    solution: ["/soluciones/reportes-de-presentismo/", "Reportes de presentismo"],
    cleaning: true,
  },
  "gestion-de-servicios-multirrubro-limpieza-y-seguridad-mismo-cliente": { solution: supervision, cleaning: true },
  "control-de-vigiladores-garita-sin-relevo-y-ronda": { solution: security },
  "supervision-de-personal-de-limpieza-primeros-30-minutos": { solution: supervision, cleaning: true },
  "guardia-de-mantenimiento-en-edificios-tecnico-ausente": {
    solution: ["/casos-de-uso/gestion-de-servicios-de-mantenimiento/", "Gestión de servicios de mantenimiento"],
  },
  "personal-de-limpieza-y-seguridad-en-un-mismo-edificio": { solution: scheduling, cleaning: true },
  "cobertura-de-puestos-cuando-el-relevo-no-llega": { solution: security },
  "aviso-de-enfermedad-primera-jornada-cobertura": { solution: replacements },
  "reemplazo-de-personal-limpieza-cuando-no-llega": { solution: replacements, cleaning: true },
  "cuando-excel-no-alcanza-para-gestionar-turnos-de-personal": { solution: scheduling },
  "control-asistencia-personal-limpieza-varios-edificios": { solution: attendance, cleaning: true },
};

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
      <a href="/preguntas-frecuentes/">Preguntas frecuentes</a>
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
  ogImage: string;
  body: string;
  jsonLd?: Record<string, unknown>;
}): string => {
  const socialTitle = `${input.title} | ${BRAND_NAME}`;
  const jsonLdNonce = input.cspNonce?.trim()
    ? ` nonce="${escapeHtml(input.cspNonce.trim())}"`
    : "";
  const jsonLd = input.jsonLd
    ? `<script type="application/ld+json"${jsonLdNonce}>${JSON.stringify(input.jsonLd).replace(/</g, "\\u003c")}</script>`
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
  <meta property="og:image" content="${escapeHtml(input.ogImage)}" />
  <meta name="twitter:image" content="${escapeHtml(input.ogImage)}" />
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

const buildMarketingBlogArticleStructuredData = (
  article: MarketingBlogPublicArticleRevision,
  canonicalUrl: string,
  description: string,
  imageUrl: string,
  publicOrigin: string,
): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "Article",
  headline: article.title,
  description,
  image: imageUrl,
  author: { "@type": "Organization", name: BRAND_NAME, url: `${publicOrigin}/` },
  publisher: {
    "@type": "Organization",
    name: BRAND_NAME,
    url: `${publicOrigin}/`,
    logo: { "@type": "ImageObject", url: `${publicOrigin}${BRAND_LOGO}` },
  },
  datePublished: article.publishedAt ?? undefined,
  dateModified: article.publishedContentAt ?? article.publishedAt ?? undefined,
  mainEntityOfPage: canonicalUrl,
});

export const renderMarketingBlogArticlePageHtml = (input: {
  article: MarketingBlogPublicArticleRevision;
  publicOrigin: string;
  imageUrl?: string | null;
  relatedArticle?: Pick<MarketingBlogPublicArticleRevision, "slug" | "title">;
  cspNonce?: string | null;
}): string => {
  const { article } = input;
  const canonicalUrl = `${input.publicOrigin}/blog/${encodeURIComponent(article.slug)}/`;
  const title = article.metaTitle?.trim() || article.title;
  const description =
    article.metaDescription?.trim() || article.summary?.trim() || article.title;
  const summary = article.summary?.trim() ?? "";
  const imageUrl = input.imageUrl || `${input.publicOrigin}${BRAND_LOGO}`;
  const links = Object.hasOwn(articleSolutions, article.slug)
    ? articleSolutions[article.slug]
    : { solution: supervision };
  const [solutionPath, solutionTitle] = links.solution;
  const bodyHtml = renderMarketingBlogMarkdownToSafeHtml(
    prepareMarketingBlogArticleBodyMarkdown(article.bodyMarkdown),
  )
    // The Markdown renderer emits literal table tags and escapes raw HTML.
    .replaceAll("<table>", '<div class="marketing-blog-table-scroll" role="region" aria-label="Tabla" tabindex="0"><table>')
    .replaceAll("</table>", "</table></div>");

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
    ? `<p class="blog-date"><time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(formatPublishedDate(article.publishedAt))}</time>${updatedLine}</p>`
    : "";

  const body = `
  <main class="marketing-blog-public-article">
    <article>
      <header class="blog-section blog-hero">
        <div class="blog-reading">
          <nav class="blog-breadcrumbs" aria-label="Miga de pan">
            <a href="/blog/">Blog</a>
            <span aria-hidden="true">/</span>
            <span>${escapeHtml(article.title)}</span>
          </nav>
          <p class="blog-chip">Artículo</p>
          <h1 class="blog-title">${escapeHtml(article.title)}</h1>
          ${summary ? `<p class="blog-lead">${escapeHtml(summary)}</p>` : ""}
          ${publishedLine}
        </div>
      </header>
      <div class="blog-section blog-reading marketing-blog-markdown-body">
        ${heroBlock}
        ${bodyHtml}
      </div>
      <div class="blog-section blog-surface">
        <section class="blog-reading" aria-labelledby="blog-related">
          <h2 id="blog-related">Recursos relacionados</h2>
          <ul class="blog-related-cards">
            <li class="blog-card blog-card-body"><a href="${solutionPath}">${solutionTitle}</a></li>
            ${links.cleaning ? '<li class="blog-card blog-card-body"><a href="/software-empresas-limpieza/">Software para empresas de limpieza</a></li>' : ""}
            ${input.relatedArticle ? `<li class="blog-card blog-card-body"><a href="/blog/${encodeURIComponent(input.relatedArticle.slug)}/">${escapeHtml(input.relatedArticle.title)}</a></li>` : ""}
          </ul>
        </section>
      </div>
    </article>
  </main>`;

  return pageShell({
    title,
    description,
    canonicalUrl,
    cspNonce: input.cspNonce,
    ogType: "article",
    ogImage: imageUrl,
    jsonLd: buildMarketingBlogArticleStructuredData(article, canonicalUrl, description, imageUrl, input.publicOrigin),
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
    parts.push(`<a class="blog-ghost" rel="prev" href="${escapeHtml(href)}">Anterior</a>`);
  }
  for (let p = 1; p <= input.totalPages; p += 1) {
    const href = p <= 1 ? `${input.publicOrigin}/blog/` : `${input.publicOrigin}/blog/?page=${p}`;
    if (p === input.page) {
      parts.push(`<span class="blog-ghost" aria-current="page">${p}</span>`);
    } else {
      parts.push(`<a class="blog-ghost" href="${escapeHtml(href)}">${p}</a>`);
    }
  }
  if (input.page < input.totalPages) {
    const next = input.page + 1;
    parts.push(
      `<a class="blog-ghost" rel="next" href="${escapeHtml(`${input.publicOrigin}/blog/?page=${next}`)}">Siguiente</a>`,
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
      return `<li class="blog-card">
        <div class="blog-card-body">
          <div>
            ${date ? `<time class="blog-chip" datetime="${escapeHtml(item.publishedAt ?? "")}">${escapeHtml(date)}</time>` : ""}
            <p class="blog-card-title"><a href="${escapeHtml(href)}">${escapeHtml(item.title)}</a></p>
            ${summary ? `<p class="blog-card-summary">${escapeHtml(summary)}</p>` : ""}
          </div>
          ${image}
        </div>
      </li>`;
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
  <main class="marketing-blog-public-list">
    <header class="blog-section blog-hero">
      <div class="blog-frame">
        <h1 class="blog-eyebrow">Blog</h1>
        <h2 class="blog-title">Guías de gestión operativa</h2>
        <p class="blog-lead">${BLOG_DESCRIPTION}</p>
        <div class="blog-hero-actions"><a class="blog-primary" href="/#solicitar-demo">Solicitá una demo</a></div>
      </div>
    </header>
    <section class="blog-section blog-surface" aria-label="Notas del blog">
      <div class="blog-frame">
        <ul class="marketing-blog-public-cards">${listItems || "<li><p>No hay artículos publicados.</p></li>"}</ul>
        ${renderPaginationNav({ publicOrigin: input.publicOrigin, page: input.page, totalPages })}
      </div>
    </section>
  </main>`;

  return pageShell({
    title: "Blog de gestión operativa",
    description: BLOG_DESCRIPTION,
    canonicalUrl,
    headExtras: `${prev}\n  ${next}`,
    cspNonce: input.cspNonce,
    ogType: "website",
    ogImage: `${input.publicOrigin}${BRAND_LOGO}`,
    body,
  });
};