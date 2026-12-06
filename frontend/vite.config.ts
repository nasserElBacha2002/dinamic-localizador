import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { gtagSnippetPlugin } from "./vite-plugins/gtag-snippet-plugin";

export default defineConfig({
  plugins: [gtagSnippetPlugin(), react()],
  resolve: {
    alias: {
      marked: resolve(__dirname, "node_modules/marked/lib/marked.esm.js"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
  },
});
