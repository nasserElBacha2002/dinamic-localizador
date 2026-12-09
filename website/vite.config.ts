import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { editorialPrerenderPlugin } from "./vite-plugins/editorial-prerender-plugin";
import { cleaningLandingPrerenderPlugin } from "./vite-plugins/cleaning-landing-prerender-plugin";
import { faqPrerenderPlugin } from "./vite-plugins/faq-prerender-plugin";
import { homePrerenderPlugin } from "./vite-plugins/home-prerender-plugin";
import { privacyPolicyPrerenderPlugin } from "./vite-plugins/privacy-prerender-plugin";
import { cookieConsentDevPlugin } from "./vite-plugins/cookie-consent-dev-plugin";
import { gtagSnippetPlugin } from "./vite-plugins/gtag-snippet-plugin";

export default defineConfig({
  plugins: [
    cookieConsentDevPlugin(),
    gtagSnippetPlugin(),
    homePrerenderPlugin(),
    faqPrerenderPlugin(),
    cleaningLandingPrerenderPlugin(),
    privacyPolicyPrerenderPlugin(),
    editorialPrerenderPlugin(),
    react(),
  ],
  server: {
    host: "0.0.0.0",
    port: 8085,
    proxy: {
      "/blog": {
        target: process.env.VITE_BLOG_PROXY_TARGET ?? "http://127.0.0.1:3004",
        changeOrigin: true,
      },
      "/api/public/marketing/blog": {
        target: process.env.VITE_BLOG_PROXY_TARGET ?? "http://127.0.0.1:3004",
        changeOrigin: true,
      },
    },
  },
  build: {
    assetsDir: "marketing-assets",
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        faq: resolve(__dirname, "preguntas-frecuentes/index.html"),
        cleaningLanding: resolve(__dirname, "software-empresas-limpieza/index.html"),
        privacyPolicy: resolve(__dirname, "privacidad/index.html"),
        cookieConsent: resolve(__dirname, "src/analytics/cookie-consent-bootstrap.ts"),
      },
      output: {
        entryFileNames(chunkInfo) {
          if (chunkInfo.name === "cookieConsent") {
            return "marketing/cookie-consent.js";
          }
          return "marketing-assets/[name]-[hash].js";
        },
      },
    },
  },
});
