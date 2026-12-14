import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import {
  FAQ_PRIMARY_CTA_LABEL,
  LANDING_FAQ,
  LANDING_INTERNAL_LINKS,
  landingFaqAnswerPlainText,
} from "../src/content/landing-editorial";
import { escapeHtml, renderLandingFaqHtml } from "../src/content/landing-prerender-blocks";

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
        const jsonLd = JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: LANDING_FAQ.items.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: landingFaqAnswerPlainText(item),
            },
          })),
        }).replaceAll("<", "\\u003c");
        const prerender = `<main id="faq-seo-prerender" class="faq-page">
  <nav aria-label="Enlaces del sitio">
    <a href="/">Inicio</a>
  </nav>
  <section id="${LANDING_FAQ.sectionId}" aria-labelledby="faq-title">
    <h1 id="faq-title">${LANDING_FAQ.sectionTitle}</h1>
${renderLandingFaqHtml()}
    <a class="faq-primary-cta" href="${LANDING_INTERNAL_LINKS.solicitarDemo}">${escapeHtml(FAQ_PRIMARY_CTA_LABEL)}</a>
  </section>
</main>`;
        return html
          .replace("</head>", `    <script type="application/ld+json">${jsonLd}</script>\n  </head>`)
          .replace('<div id="root"></div>', `${prerender}\n    <div id="root"></div>`);
      },
    },
  };
}
