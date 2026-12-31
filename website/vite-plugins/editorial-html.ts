import { OPERATIONS_APP_PUBLIC_ORIGIN } from "../src/config/operations-app-url";
import { BRAND_FAVICON_SRC, BRAND_LOGO_HORIZONTAL_SRC, BRAND_PRODUCT_NAME } from "../src/brand/brand-assets";
import { CLEANING_LANDING_SEO } from "../src/content/cleaning-landing-content";
import { EDITORIAL_INDEX_PATH, editorialCategories, editorialPages, editorialPath } from "../src/content/editorial";
import type { EditorialPage } from "../src/content/editorial/types";
import { buildGtagHeadSnippet } from "../src/analytics/gtag-snippet";
import { LANDING_FAQ, LANDING_INTERNAL_LINKS, LANDING_OG_IMAGE } from "../src/content/landing-editorial";
import { linkedInFollowLinkHtml } from "../src/content/linkedin-follow";
import {
  EDITORIAL_LAUNCH_OFFER_MOUNT_ID,
  FACILITY_EDITORIAL_PATH,
  SECURITY_EDITORIAL_PATH,
} from "../src/content/editorial-launch-offer";
import { whatsappContactLinkHtml } from "../src/content/whatsapp-contact";

export const EDITORIAL_STYLES_PATH = "/marketing/editorial.css";
export { EDITORIAL_LAUNCH_OFFER_MOUNT_ID, FACILITY_EDITORIAL_PATH, SECURITY_EDITORIAL_PATH } from "../src/content/editorial-launch-offer";

function editorialLaunchOfferMount(pathname: string) {
  if (pathname !== SECURITY_EDITORIAL_PATH && pathname !== FACILITY_EDITORIAL_PATH) {
    return "";
  }
  return `<div id="${EDITORIAL_LAUNCH_OFFER_MOUNT_ID}"></div>`;
}

const origin = new URL(CLEANING_LANDING_SEO.canonicalUrl).origin;
const demoLink = LANDING_INTERNAL_LINKS.solicitarDemo;
const resourcesLabel = "Recursos";
const schemaContext = "https://schema.org";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
})[char]!);

function link(href: string, text: string) {
  return `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
}

function demoCta(href: string = demoLink) {
  return `<a class="cta" href="${escapeHtml(href)}">Solicitar una demo</a>`;
}

function renderLeadParagraph(page: EditorialPage) {
  if (page.introductionLinks) {
    return page.introductionLinks.parts
      .map((part) => (typeof part === "string" ? escapeHtml(part) : link(part[0], part[1])))
      .join("");
  }
  return escapeHtml(page.introduction);
}

function layout({
  pathname,
  title,
  description,
  body,
  schema,
  demoHref,
}: {
  pathname: string;
  title: string;
  description: string;
  body: string;
  schema: object;
  demoHref?: string;
}) {
  const canonical = `${origin}${pathname}`;
  const socialTitle = `${title} | ${BRAND_PRODUCT_NAME}`;
  const jsonLd = JSON.stringify(schema).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(socialTitle)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <link rel="icon" href="${BRAND_FAVICON_SRC}">
  <link rel="stylesheet" href="${EDITORIAL_STYLES_PATH}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(socialTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta property="og:image" content="${escapeHtml(LANDING_OG_IMAGE.url)}">
  <meta property="og:image:alt" content="${escapeHtml(LANDING_OG_IMAGE.alt)}">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${jsonLd}</script>
  ${buildGtagHeadSnippet()}
</head>
<body class="marketing-root editorial">
  <header class="site-header">
    <div class="frame header-inner">
      <a href="/" aria-label="Inicio Dinamic Operations"><img src="${BRAND_LOGO_HORIZONTAL_SRC}" alt="Dinamic Operations" width="480" height="150"></a>
      ${demoCta(demoHref)}
    </div>
  </header>
  <main class="frame">${body}</main>
  <footer class="site-footer">
    <nav class="frame footer-inner" aria-label="Enlaces del sitio">
      ${link("/", "Inicio")}
      ${link(EDITORIAL_INDEX_PATH, resourcesLabel)}
      ${link("/blog/", "Blog de gestión operativa")}
      ${link(LANDING_INTERNAL_LINKS.faq, LANDING_FAQ.sectionTitle)}
      ${link(LANDING_INTERNAL_LINKS.privacidad, "Política de privacidad")}
      <button type="button" class="cookie-preferences" data-cookie-preferences>Preferencias de cookies</button>
      ${whatsappContactLinkHtml("footer")}
      ${linkedInFollowLinkHtml()}
    </nav>
  </footer>
  <script type="module" src="/marketing/cookie-consent.js"></script>
</body>
</html>
`;
}

export function buildEditorialPage(page: EditorialPage) {
  const pathname = editorialPath(page);
  const details = page.maintenanceDetails;
  const securityDemo = pathname === SECURITY_EDITORIAL_PATH;
  const demoHref = securityDemo ? "#solicitar-demo" : demoLink;
  const related = page.related.map((slug) => {
    const target = editorialPages.find((candidate) => candidate.slug === slug);
    if (!target || target === page) throw new Error(`Enlace editorial inválido: ${page.slug} → ${slug}`);
    return `<li>${link(editorialPath(target), target.title)}</li>`;
  }).join("\n");
  const paragraphs = (items: readonly string[]) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join("\n");

  return layout({
    pathname,
    title: page.title,
    description: page.description,
    demoHref,
    body: `
    <nav class="breadcrumbs" aria-label="Ruta de navegación">${link("/", "Inicio")} <span aria-hidden="true">/</span> ${link(EDITORIAL_INDEX_PATH, resourcesLabel)}</nav>
    <article>
      <header class="hero">
        <p class="category">${editorialCategories[page.category]}</p>
        <h1>${escapeHtml(page.heading)}</h1>
        <p class="lead">${renderLeadParagraph(page)}</p>
        ${editorialLaunchOfferMount(pathname)}${details ? `<div class="hero-actions">${demoCta()}${link(`${OPERATIONS_APP_PUBLIC_ORIGIN}/registro/prueba-gratis`, "Probá gratis 15 días")}</div>` : demoCta(demoHref)}
      </header>${details ? `
      <section><h2>Qué cubre y qué no</h2>${details.coverage.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("")}</section>` : ""}
      <section><h2>El problema operativo</h2><p>${escapeHtml(page.problem)}</p></section>
      <section><h2>${page.category === "recursos" ? "Cómo aplicarlo" : "Cómo funciona"}</h2><ol>${paragraphs(page.workflow)}</ol>${details ? `<p>Para organizar las visitas entre plantas, ${link(...details.contextualLinks[0])}. Y ${link(...details.contextualLinks[1])} para cubrir la visita acordada con el cliente.</p>` : ""}</section>
      <section><h2>Qué podés mejorar</h2><ul>${paragraphs(page.benefits)}</ul></section>
      <section class="example"><h2>Ejemplo ilustrativo</h2><p>${escapeHtml(page.example)}</p></section>
      <section class="faq">
        <h2>Preguntas frecuentes</h2>
        ${page.faq.map(([question, answer]) => `<div><h3>${escapeHtml(question)}</h3><p>${escapeHtml(answer)}</p></div>`).join("\n")}
      </section>
      <section><h2>También te puede interesar</h2><ul>${related}</ul></section>
      <section class="demo"${securityDemo ? ' id="solicitar-demo"' : ""}><h2>Probá este flujo con un servicio tuyo</h2>${securityDemo
        ? `<div id="security-demo-form-root">${demoCta()}</div>`
        : demoCta()}</section>
    </article>`,
    schema: {
      "@context": schemaContext,
      "@graph": [
        {
          "@type": page.category === "recursos" ? "Article" : "WebPage",
          "@id": `${origin}${pathname}`,
          url: `${origin}${pathname}`,
          name: page.title,
          headline: page.heading,
          description: page.description,
          inLanguage: "es-AR",
          publisher: { "@type": "Organization", name: BRAND_PRODUCT_NAME, url: `${origin}/` },
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Inicio", item: `${origin}/` },
            { "@type": "ListItem", position: 2, name: resourcesLabel, item: `${origin}${EDITORIAL_INDEX_PATH}` },
            { "@type": "ListItem", position: 3, name: page.heading, item: `${origin}${pathname}` },
          ],
        },
        ...(details ? [{
          "@type": "FAQPage",
          mainEntity: page.faq.map(([question, answer]) => ({
            "@type": "Question",
            name: question,
            acceptedAnswer: { "@type": "Answer", text: answer },
          })),
        }] : []),
      ],
    },
  });
}

export function buildEditorialIndex() {
  const description = "Explorá soluciones, casos de uso y guías sobre asistencia, planificación y coordinación de equipos de servicio con Dinamic Operations.";
  return layout({
    pathname: EDITORIAL_INDEX_PATH,
    title: "Recursos de gestión operativa",
    description,
    body: `
    <header class="hero index-hero">
      <h1>Recursos para gestionar equipos y servicios</h1>
      <p class="lead">Explorá soluciones de Dinamic Operations, casos de uso y guías para organizar turnos, controlar asistencias y coordinar equipos.</p>
    </header>
    ${Object.entries(editorialCategories).map(([category, title]) => `
    <section class="index-group">
      <h2>${title}</h2>
      <ul class="cards">${editorialPages.filter((page) => page.category === category).map((page) => `
        <li><h3>${link(editorialPath(page), page.title)}</h3><p>${escapeHtml(page.description)}</p></li>`).join("")}</ul>
    </section>`).join("")}
    <section class="index-group">
      <h2>Últimos artículos</h2>
      <ul>
        <li>${link("/blog/grupo-de-whatsapp-para-coordinar-personal-de-limpieza/", "Grupo de WhatsApp para coordinar limpieza")}</li>
        <li>${link("/blog/reporte-de-servicio-de-limpieza-cuando-hubo-una-ausencia/", "Cómo reportar un servicio de limpieza cuando hubo una ausencia")}</li>
        <li>${link("/blog/gestion-de-servicios-multirrubro-limpieza-y-seguridad-mismo-cliente/", "Cómo coordinar limpieza y seguridad para un mismo cliente")}</li>
      </ul>
    </section>
    <section class="index-group">
      <h2>${link(LANDING_INTERNAL_LINKS.faq, LANDING_FAQ.sectionTitle)}</h2>
    </section>
    <section class="index-industry"><h2>Software para empresas de limpieza</h2><p>${link(CLEANING_LANDING_SEO.pathname, "Ver la solución para servicios de limpieza")}</p></section>`,
    schema: {
      "@context": schemaContext,
      "@type": "CollectionPage",
      name: "Recursos para gestionar equipos y servicios",
      description,
      inLanguage: "es-AR",
      url: `${origin}${EDITORIAL_INDEX_PATH}`,
      mainEntity: {
        "@type": "ItemList",
        itemListElement: editorialPages.map((page, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: page.title,
          url: `${origin}${editorialPath(page)}`,
        })),
      },
    },
  });
}

export function appendEditorialSitemap(sitemap: string) {
  const paths = [EDITORIAL_INDEX_PATH, ...editorialPages.map(editorialPath)];
  const entries = paths.map((pathname) => `  <url><loc>${origin}${pathname}</loc></url>`).join("\n");
  if (!sitemap.includes("</urlset>")) throw new Error("Sitemap de marketing sin cierre urlset");
  return sitemap.replace("</urlset>", `${entries}\n</urlset>`);
}
