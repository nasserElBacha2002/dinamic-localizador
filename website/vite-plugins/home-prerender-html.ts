import { HOME_FAQ, homeTrialFacts, SECURITY_PRIVATE_PATH } from "../src/content/home-faq-content";
import { EDITORIAL_INDEX_PATH } from "../src/content/editorial/index-path";
import {
  buildHomeJsonLd,
  LANDING_FAQ,
  LANDING_INTERNAL_LINKS,
  LANDING_PDR_FRAMEWORK,
  LANDING_PRERENDER_ANCHORS,
  LANDING_PRERENDER_FALLBACK,
  LANDING_PUBLIC_CONTACT_EMAIL,
} from "../src/content/landing-editorial";
import { COMMERCIAL_SECTION, HERO_CONTENT, OPERATIONS_SUMMARY_CONTENT, SITUATIONS, SITUATIONS_SUPPORTING_TEXT } from "../src/content/landing-content";
import {
  renderLandingCommercialFeaturesHtml,
  renderLandingPdrHtml,
} from "../src/content/landing-prerender-blocks";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** HTML semántico inicial para crawlers y fallback sin JS (fuente única: landing-content + landing-editorial). */
export function buildHomePrerenderHtml(): string {
  return `<article id="home-seo-prerender" data-home-seo-prerender class="home-seo-prerender">
  <header>
    <p>${escapeHtml(HERO_CONTENT.eyebrow)}</p>
    <h1>${escapeHtml(HERO_CONTENT.title)}</h1>
    <p>${escapeHtml(HERO_CONTENT.lead)}</p>
    <!-- DIN-642 fase F: espacio reservado para la oferta de lanzamiento. No completar en DIN-669. -->
    <div data-slot="launch-offer-hero" hidden aria-hidden="true"></div>
    <p>
      <a href="${escapeHtml(HERO_CONTENT.ctaPrimary.href)}">${escapeHtml(HERO_CONTENT.ctaPrimary.label)}</a>
      ·
      <a href="${escapeHtml(HERO_CONTENT.ctaSecondary.href)}">${escapeHtml(HERO_CONTENT.ctaSecondary.label)}</a>
    </p>
    <p><small>${escapeHtml(HERO_CONTENT.trialNote)}</small></p>
  </header>
  <section aria-labelledby="home-prerender-pdr">
    <h2 id="home-prerender-pdr">${escapeHtml(LANDING_PDR_FRAMEWORK.sectionTitle)}</h2>
    <p>${escapeHtml(LANDING_PDR_FRAMEWORK.intro)}</p>
${renderLandingPdrHtml()}
  </section>
  <section id="${escapeHtml(LANDING_PRERENDER_ANCHORS.comoFunciona)}" aria-labelledby="home-prerender-como-funciona">
    <h2 id="home-prerender-como-funciona">${escapeHtml(LANDING_PRERENDER_FALLBACK.comoFunciona.title)}</h2>
    <p>${escapeHtml(LANDING_PRERENDER_FALLBACK.comoFunciona.body)}</p>
  </section>
  <section id="${LANDING_PRERENDER_ANCHORS.control}" aria-labelledby="home-prerender-control">
    <h2 id="home-prerender-control">Simple para ellos. Control para vos.</h2>
    <p>Fichaje con ubicación, avisos y cambios directamente por WhatsApp.</p>
  </section>
  <section id="${LANDING_PRERENDER_ANCHORS.comercial}" aria-labelledby="home-prerender-commercial">
    <h2 id="home-prerender-commercial">${escapeHtml(COMMERCIAL_SECTION.title)}</h2>
    <p>${escapeHtml(COMMERCIAL_SECTION.lead)}</p>
    <ul>
${renderLandingCommercialFeaturesHtml()}
    </ul>
  </section>
  <section id="${escapeHtml(LANDING_PRERENDER_ANCHORS.situaciones)}" aria-labelledby="home-prerender-situaciones">
    <h2 id="home-prerender-situaciones">Situaciones reales</h2>
    <p>${escapeHtml(SITUATIONS_SUPPORTING_TEXT)}</p>
${SITUATIONS.map(({ id, title, line }) => `    <article id="situation-${escapeHtml(id)}">
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(line)}</p>
    </article>`).join("\n")}
    <div id="${LANDING_PRERENDER_ANCHORS.operaciones}">
      <h3>${escapeHtml(OPERATIONS_SUMMARY_CONTENT.title)}</h3>
      <p>${escapeHtml(OPERATIONS_SUMMARY_CONTENT.lead)}</p>
    </div>
  </section>
  <section id="${HOME_FAQ.id}" aria-labelledby="home-faq-title">
    <h2 id="home-faq-title">${escapeHtml(HOME_FAQ.title)}</h2>
    <details>
      <summary>${escapeHtml(HOME_FAQ.trialQuestion)}</summary>
      <ul>${homeTrialFacts().map((fact) => `<li>${escapeHtml(fact)}</li>`).join("")}</ul>
    </details>
    <details>
      <summary>${escapeHtml(HOME_FAQ.securityQuestion)}</summary>
      <p>${escapeHtml(HOME_FAQ.securityAnswer)} <a href="${SECURITY_PRIVATE_PATH}">${escapeHtml(HOME_FAQ.securityLinkLabel)}</a></p>
    </details>
    <details>
      <summary>${escapeHtml(HOME_FAQ.setupQuestion)}</summary>
      <p>${escapeHtml(HOME_FAQ.setupAnswer)}</p>
    </details>
    <!-- DIN-642 fase F: espacio reservado para la oferta de lanzamiento. No completar en DIN-669. -->
    <div data-slot="launch-offer-faq" hidden aria-hidden="true"></div>
  </section>
  <section id="${escapeHtml(LANDING_PRERENDER_ANCHORS.solicitarDemo)}" aria-labelledby="home-prerender-solicitar-demo">
    <h2 id="home-prerender-solicitar-demo">${escapeHtml(LANDING_PRERENDER_FALLBACK.solicitarDemo.title)}</h2>
    <ul>
      <li><a href="${escapeHtml(LANDING_INTERNAL_LINKS.limpieza)}">Limpieza</a></li>
      <li>Facility</li>
      <li><a href="${SECURITY_PRIVATE_PATH}">Seguridad privada</a></li>
      <li>Servicios tercerizados</li>
      <li>Equipos distribuidos</li>
    </ul>
    <p>${escapeHtml(LANDING_PRERENDER_FALLBACK.solicitarDemo.body)} <a href="mailto:${escapeHtml(LANDING_PUBLIC_CONTACT_EMAIL)}">${escapeHtml(LANDING_PUBLIC_CONTACT_EMAIL)}</a> ${escapeHtml(LANDING_PRERENDER_FALLBACK.solicitarDemo.emailSuffix)} <a href="${escapeHtml(LANDING_INTERNAL_LINKS.privacidad)}">Política de privacidad</a>.</p>
  </section>
  <nav aria-label="Enlaces del sitio (contenido estático)">
    <a href="${escapeHtml(LANDING_INTERNAL_LINKS.comoFunciona)}">Cómo funciona</a>
    ·
    <a href="${LANDING_INTERNAL_LINKS.control}">Control</a>
    ·
    <a href="${escapeHtml(LANDING_INTERNAL_LINKS.solicitarDemo)}">${escapeHtml(HERO_CONTENT.ctaPrimary.label)}</a>
    ·
    <a href="${escapeHtml(LANDING_INTERNAL_LINKS.privacidad)}">Privacidad</a>
    ·
    <a href="${EDITORIAL_INDEX_PATH}">Recursos</a>
    ·
    <a href="/blog/">Blog de gestión operativa</a>
    ·
    <a href="${LANDING_INTERNAL_LINKS.faq}">${LANDING_FAQ.sectionTitle}</a>
  </nav>
</article>`;
}

export function buildHomeHeadSnippets(): string {
  const jsonLd = buildHomeJsonLd();
  return `${HOME_PRERENDER_STYLE_SNIPPET}
<script type="application/ld+json">${jsonLd}</script>`;
}

/** Con JS: ocultar antes del primer paint; sin JS: fallback legible (mismo patrón que cleaning/privacidad). */
export const HOME_PRERENDER_STYLE_SNIPPET = `<script>document.documentElement.classList.add("has-js");</script>
<style>
  html.has-js #home-seo-prerender { display: none !important; }
  .home-seo-prerender { font-family: Inter, system-ui, sans-serif; color: #082433; max-width: 42rem; margin: 2rem auto; padding: 0 1rem 2rem; line-height: 1.55; }
  .home-seo-prerender a { color: #ff5a00; }
  .home-seo-prerender h2 { font-size: 1.35rem; margin: 1.75rem 0 0.75rem; }
  .home-seo-prerender h3 { font-size: 1.05rem; margin: 1rem 0 0.35rem; display: inline; font-weight: 600; }
</style>`;
