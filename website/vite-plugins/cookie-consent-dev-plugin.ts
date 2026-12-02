import type { Plugin } from "vite";

const PUBLIC_PATH = "/marketing/cookie-consent.js";
const SOURCE_PATH = "/src/analytics/cookie-consent-bootstrap.ts";

/** En dev, las páginas editoriales piden el mismo URL estable que el build. */
export function cookieConsentDevPlugin(): Plugin {
  return {
    name: "cookie-consent-dev",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? "";
        const queryIndex = url.indexOf("?");
        const path = queryIndex === -1 ? url : url.slice(0, queryIndex);
        if (path === PUBLIC_PATH) {
          const query = queryIndex === -1 ? "" : url.slice(queryIndex);
          req.url = `${SOURCE_PATH}${query}`;
        }
        next();
      });
    },
  };
}
