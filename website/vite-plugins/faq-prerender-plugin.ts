import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { LANDING_FAQ, LANDING_INTERNAL_LINKS } from "../src/content/landing-editorial";
import { renderLandingFaqHtml } from "../src/content/landing-prerender-blocks";

const faqIndex = fileURLToPath(new URL("../preguntas-frecuentes/index.html", import.meta.url));

export function faqPrerenderPlugin(): Plugin {
  return {
    name: "faq-prerender",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (ctx.filename !== faqIndex) {
          return html;
        }
        const prerender = `<main id="faq-seo-prerender">
  <nav aria-label="Enlaces del sitio">
    <a href="/">Inicio</a>
    <a href="${LANDING_INTERNAL_LINKS.solicitarDemo}">Solicitar una demo</a>
  </nav>
  <section id="${LANDING_FAQ.sectionId}">
    <h1>${LANDING_FAQ.sectionTitle}</h1>
${renderLandingFaqHtml()}
  </section>
</main>`;
        return html.replace('<div id="root"></div>', `${prerender}\n    <div id="root"></div>`);
      },
    },
  };
}
