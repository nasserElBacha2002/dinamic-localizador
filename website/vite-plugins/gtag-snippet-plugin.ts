import type { Plugin } from "vite";
import { buildGtagHeadSnippet } from "../src/analytics/gtag-snippet";

/** Inserta el cargador de gtag en el HTML inicial, antes de que el resto de scripts corra. */
export function gtagSnippetPlugin(): Plugin {
  return {
    name: "gtag-snippet",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        if (html.includes("data-dop-gtag-loader")) {
          return html;
        }
        return html.replace("</head>", `${buildGtagHeadSnippet()}\n</head>`);
      },
    },
  };
}
