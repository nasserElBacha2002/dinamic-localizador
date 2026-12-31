import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { Window } from "happy-dom";
import { EDITORIAL_INDEX_PATH, editorialPages, editorialPath } from "../content/editorial";
import { LANDING_INTERNAL_LINKS } from "../content/landing-editorial";
import { LINKEDIN_COMPANY_URL, LINKEDIN_FOLLOW_LABEL } from "../content/linkedin-follow";
import { WHATSAPP_CONTACT_URL } from "../content/whatsapp-contact";
import { GA4_MEASUREMENT_ID, GOOGLE_ADS_ID, GTAG_SCRIPT_SRC } from "../analytics/gtag-snippet";
import {
  EDITORIAL_LAUNCH_OFFER_MOUNT_ID,
  FACILITY_EDITORIAL_PATH,
  SECURITY_EDITORIAL_PATH,
} from "../content/editorial-launch-offer";
import { appendEditorialSitemap, buildEditorialIndex, buildEditorialPage } from "../../vite-plugins/editorial-html";
import { buildHomePrerenderHtml } from "../../vite-plugins/home-prerender-html";

const origin = "https://dinamicoperations.com";
const securityPath = SECURITY_EDITORIAL_PATH;
const maintenancePath = FACILITY_EDITORIAL_PATH;
const trialUrl = "https://app.dinamicoperations.com/registro/prueba-gratis";
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const window = new Window();
const parse = (html: string, type: "text/html" | "text/xml" = "text/html") =>
  new window.DOMParser().parseFromString(html, type);
const hrefs = (html: string) => [...parse(html).querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
// The backend owns these routes, so they do not appear in the website sitemap.
const blogPaths = [
  "/blog/",
  "/blog/grupo-de-whatsapp-para-coordinar-personal-de-limpieza/",
  "/blog/reporte-de-servicio-de-limpieza-cuando-hubo-una-ausencia/",
  "/blog/gestion-de-servicios-multirrubro-limpieza-y-seguridad-mismo-cliente/",
];
const pages = [
  [EDITORIAL_INDEX_PATH, buildEditorialIndex()],
  ...editorialPages.map((page) => [editorialPath(page), buildEditorialPage(page)] as const),
] as const;

describe("DIN-583: contenido editorial prerenderizado", () => {
  it("publica 15 destinos editoriales distintos y un índice visible desde la Home", () => {
    const paths = editorialPages.map(editorialPath);
    assert.ok(paths.length >= 15);
    assert.equal(new Set(paths).size, paths.length);
    assert.equal(new Set(editorialPages.map((page) => page.slug)).size, paths.length);
    assert.ok(hrefs(buildHomePrerenderHtml()).includes(EDITORIAL_INDEX_PATH));
    const indexLinks = hrefs(buildEditorialIndex());
    for (const path of paths) assert.ok(indexLinks.includes(path), path);
    assert.ok(indexLinks.includes(LANDING_INTERNAL_LINKS.limpieza));
    assert.deepEqual(indexLinks.filter((href) => href?.startsWith("/blog/")).sort(), [...blogPaths].sort());
  });

  it("mantiene títulos, descripciones, H1 y FAQ únicos con canonicals y datos estructurados coherentes", () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    const headings = new Set<string>();
    const questions = new Set<string>();
    for (const [path, html] of pages) {
      const doc = parse(html);
      const heading = doc.querySelector("main h1")?.textContent;
      const description = doc.querySelector('meta[name="description"]')?.getAttribute("content");
      assert.equal(doc.querySelectorAll("h1").length, 1, path);
      assert.ok(heading && !headings.has(heading), path);
      assert.ok(doc.title && !titles.has(doc.title), path);
      assert.ok(description && !descriptions.has(description), path);
      headings.add(heading);
      titles.add(doc.title);
      descriptions.add(description);
      assert.equal(doc.documentElement.lang, "es-AR");
      assert.equal(doc.querySelectorAll('link[rel="canonical"]').length, 1);
      assert.equal(doc.querySelector('link[rel="canonical"]')?.getAttribute("href"), `${origin}${path}`);
      assert.equal(doc.querySelector('meta[property="og:url"]')?.getAttribute("content"), `${origin}${path}`);
      const scripts = [...doc.querySelectorAll('script:not([type="application/ld+json"])')];
      assert.equal(scripts.length, 3, path);
      assert.equal(scripts[0]?.hasAttribute("data-dop-gtag-loader"), true, path);
      const boot = scripts[0]?.textContent ?? "";
      assert.ok(boot.includes("consent','default'"), path);
      assert.ok(boot.includes("ads_data_redaction"), path);
      assert.ok(boot.indexOf("consent','update'") < boot.indexOf(`'config',${JSON.stringify(GA4_MEASUREMENT_ID)}`), path);
      assert.ok(boot.includes(GOOGLE_ADS_ID), path);
      assert.equal(scripts[1]?.getAttribute("src"), GTAG_SCRIPT_SRC, path);
      assert.equal(scripts[2]?.getAttribute("src"), "/marketing/cookie-consent.js", path);
      assert.ok(!doc.querySelector("main [hidden], main [style], article [aria-hidden]"), path);
      assert.equal(doc.querySelectorAll('meta[name="robots"]').length, 0);
      const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent);
      const main = schema["@graph"]?.[0] ?? schema;
      assert.equal(main.url, `${origin}${path}`);
      assert.equal(main.headline ?? main.name, heading);
      assert.equal(main.description, description);
      if (path !== EDITORIAL_INDEX_PATH) {
        assert.equal(schema["@graph"][1].itemListElement.at(-1).item, main.url);
        assert.equal(doc.querySelectorAll(".faq h3").length, path === maintenancePath ? 4 : 2);
        assert.equal(doc.querySelectorAll("main a.cta").length, 2);
        assert.equal(doc.querySelector(".example h2")?.textContent, "Ejemplo ilustrativo");
        for (const item of doc.querySelectorAll(".faq h3")) {
          const question = item.textContent;
          assert.ok(question && !questions.has(question), path);
          questions.add(question);
        }
      }
    }
  });

  it("no genera enlaces contextuales rotos ni rutas faltantes en sitemap y robots", () => {
    const published = new Set(pages.map(([pathname]) => pathname));
    const robots = read("public/robots.txt");
    const sitemap = parse(appendEditorialSitemap(read("public/sitemap-pages.xml")), "text/xml");
    const sitemapPaths = [...sitemap.querySelectorAll("loc")].map((loc) => loc.textContent);
    assert.equal(new Set(sitemapPaths).size, sitemapPaths.length);
    assert.equal(sitemapPaths.length, pages.length + 4);
    assert.ok(sitemapPaths.includes(`${origin}${LANDING_INTERNAL_LINKS.faq}`));
    assert.ok(robots.includes(`Allow: ${LANDING_INTERNAL_LINKS.faq}$\n`));
    assert.match(robots, /^Disallow: \/$/m);
    for (const [path, html] of pages) {
      assert.ok(sitemapPaths.includes(`${origin}${path}`), path);
      assert.ok(robots.includes(`Allow: /${path.split("/")[1]}/\n`), path);
      const links = hrefs(html);
      assert.ok(links.includes(LANDING_INTERNAL_LINKS.solicitarDemo), path);
      for (const href of links) {
        assert.ok(href && (published.has(href) || [
          "/", LANDING_INTERNAL_LINKS.solicitarDemo, LANDING_INTERNAL_LINKS.privacidad, LANDING_INTERNAL_LINKS.limpieza,
          LANDING_INTERNAL_LINKS.faq, LINKEDIN_COMPANY_URL, WHATSAPP_CONTACT_URL,
          ...(path === EDITORIAL_INDEX_PATH ? blogPaths : ["/blog/"]),
          ...(path === maintenancePath ? [trialUrl] : []),
          ...(path === securityPath ? ["#solicitar-demo"] : []),
        ].includes(href)), `${path}: ${href}`);
      }
      assert.equal(parse(html).querySelector('footer a[href="/blog/"]')?.textContent, "Blog de gestión operativa");
      const document = parse(html);
      assert.equal(document.querySelector(`footer a[href="${LANDING_INTERNAL_LINKS.faq}"]`)?.textContent, "Preguntas frecuentes");
      if (path === EDITORIAL_INDEX_PATH) {
        assert.equal(document.querySelector(`main a[href="${LANDING_INTERNAL_LINKS.faq}"]`)?.textContent, "Preguntas frecuentes");
      }
      const linkedIn = document.querySelector("footer a.footer-linkedin");
      assert.ok(linkedIn, path);
      assert.equal(linkedIn.getAttribute("href"), LINKEDIN_COMPANY_URL);
      assert.equal(linkedIn.getAttribute("target"), "_blank");
      assert.equal(linkedIn.getAttribute("rel"), "noopener noreferrer");
      assert.equal(linkedIn.getAttribute("aria-label"), LINKEDIN_FOLLOW_LABEL);
      assert.equal(linkedIn.textContent, LINKEDIN_FOLLOW_LABEL);
      assert.equal(linkedIn.closest("main"), null);
      if (path !== EDITORIAL_INDEX_PATH) {
        const related = [...parse(html).querySelectorAll("main article li a")].map((a) => a.getAttribute("href")!);
        assert.equal(new Set(related).size, 2, path);
        assert.ok(related.every((href) => published.has(href) && href !== path), path);
      }
    }
  });

  it("mantiene el contenido de seguridad legible y ofrece un enlace de demo antes de montar el formulario", () => {
    for (const [path, html] of pages) {
      const doc = parse(html);
      const mount = doc.querySelector("#solicitar-demo #security-demo-form-root");
      assert.equal(Boolean(mount), path === securityPath, path);
      if (mount) {
        assert.ok(doc.querySelector('main h1')?.textContent?.includes("seguridad privada"));
        assert.equal(mount.querySelector("a")?.getAttribute("href"), LANDING_INTERNAL_LINKS.solicitarDemo);
        assert.equal(doc.querySelector("header a.cta")?.getAttribute("href"), "#solicitar-demo");
      }
    }
  });

  it("DIN-605: publica el contenido, los CTA y cuatro FAQ equivalentes al JSON-LD", () => {
    const html = pages.find(([path]) => path === maintenancePath)?.[1];
    assert.ok(html);
    const doc = parse(html);
    const article = doc.querySelector("article");
    assert.ok(article);
    assert.ok((article.textContent.match(/[\p{L}\p{N}]+/gu) ?? []).length >= 450);
    const description = doc.querySelector('meta[name="description"]')?.getAttribute("content");
    assert.ok(description && description.length <= 160);
    const schema = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent);
    const faq = schema["@graph"].find((entry: { "@type": string }) => entry["@type"] === "FAQPage");
    assert.deepEqual(faq.mainEntity, [...article.querySelectorAll(".faq > div")].map((item) => ({
      "@type": "Question",
      name: item.querySelector("h3")?.textContent,
      acceptedAnswer: { "@type": "Answer", text: item.querySelector("p")?.textContent },
    })));
    const heroLinks = [...article.querySelectorAll(".hero a")].map((item) => [item.textContent, item.getAttribute("href")]);
    assert.deepEqual(heroLinks, [["Solicitar una demo", LANDING_INTERNAL_LINKS.solicitarDemo], ["Probá gratis 15 días", trialUrl]]);
    for (const selector of [".site-header a.cta", ".demo a.cta"]) {
      const cta = doc.querySelector(selector);
      assert.equal(cta?.textContent, "Solicitar una demo");
      assert.equal(cta?.getAttribute("href"), LANDING_INTERNAL_LINKS.solicitarDemo);
    }
    assert.equal(article.querySelector(".demo h2")?.textContent, "Probá este flujo con un servicio tuyo");
    assert.equal(article.querySelector('p a[href="/soluciones/planificacion-de-turnos-y-servicios/"]')?.textContent, "planificá las visitas con turnos y servicios");
    assert.equal(article.querySelector('p a[href="/soluciones/gestion-de-ausencias-y-reemplazos/"]')?.textContent, "si falta un técnico, evaluá un reemplazo");
  });

  it("DIN-609: páginas de asistencia enlazan planificación/cobertura y evitan fichaje en title y H1", () => {
    const attendancePaths = [
      "/soluciones/control-de-asistencia/",
      "/soluciones/control-de-asistencia-por-whatsapp/",
      "/soluciones/validacion-de-asistencia-con-geolocalizacion/",
      "/soluciones/reportes-de-presentismo/",
    ] as const;
    const whatsappPath = attendancePaths[1];
    for (const path of attendancePaths) {
      const html = pages.find(([candidate]) => candidate === path)?.[1];
      assert.ok(html, path);
      const doc = parse(html);
      const title = doc.title ?? "";
      const h1 = doc.querySelector("main h1")?.textContent ?? "";
      assert.doesNotMatch(title, /fichaje/i, path);
      assert.doesNotMatch(h1, /fichaje/i, path);
      assert.doesNotMatch(h1, /^control de asistencia$/i, path);
      assert.doesNotMatch(h1, /^reportes de presentismo para revisar la asistencia$/i, path);
      const lead = doc.querySelector("article .lead");
      assert.ok(lead, path);
      assert.ok(
        lead.querySelector('a[href="/soluciones/gestion-de-ausencias-y-reemplazos/"]'),
        path,
      );
      assert.ok(
        lead.querySelector('a[href="/soluciones/planificacion-de-turnos-y-servicios/"]'),
        path,
      );
    }
    const whatsapp = parse(pages.find(([path]) => path === whatsappPath)![1]);
    assert.equal(
      whatsapp.querySelector("main h1")?.textContent,
      "Asistencia por WhatsApp conectada con la planificación del servicio",
    );
    assert.match(
      whatsapp.querySelector("article .lead")?.textContent ?? "",
      /registro de llegada por WhatsApp/i,
    );
  });

  it("DIN-764: monta la promo solo en seguridad y facility, después del lead y antes de los CTA del hero", () => {
    for (const [path, html] of pages) {
      const doc = parse(html);
      const mount = doc.getElementById(EDITORIAL_LAUNCH_OFFER_MOUNT_ID);
      const expectsMount = path === securityPath || path === maintenancePath;
      assert.equal(Boolean(mount), expectsMount, path);
      if (!expectsMount || !mount) {
        continue;
      }
      const lead = doc.querySelector("article .lead");
      assert.ok(lead);
      assert.equal(lead.nextElementSibling?.id, EDITORIAL_LAUNCH_OFFER_MOUNT_ID, path);
      assert.ok(mount.nextElementSibling?.matches("a.cta, .hero-actions"), path);
    }
  });

  it("DIN-764: el HTML de las demás páginas editoriales no cambia salvo el contenedor de promo en Ads", () => {
    const unaffected = pages.filter(([path]) => path !== securityPath && path !== maintenancePath);
    for (const [path, html] of unaffected) {
      assert.doesNotMatch(html, new RegExp(`id="${EDITORIAL_LAUNCH_OFFER_MOUNT_ID}"`), path);
    }
  });

  it("emite el mismo HTML y sitemap en el build", (t) => {
    if (!existsSync(new URL("../../dist/index.html", import.meta.url))) {
      t.skip("Requiere npm run build");
      return;
    }
    for (const [path, html] of pages) assert.equal(read(`dist${path}index.html`), html, path);
    assert.equal(read("dist/sitemap-pages.xml"), appendEditorialSitemap(read("public/sitemap-pages.xml")));
    assert.equal(read("dist/sitemap.xml"), read("public/sitemap.xml"));
    assert.match(read("dist/marketing/editorial.css"), /\.editorial \.cards/);
    assert.ok(hrefs(read("dist/index.html")).includes(EDITORIAL_INDEX_PATH));
    for (const path of ["dist/index.html", "dist/software-empresas-limpieza/index.html"]) {
      assert.equal(parse(read(path)).querySelector('a[href="/blog/"]')?.textContent, "Blog de gestión operativa");
    }
  });
});
