import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import postcss from "postcss";

const demoHrefs = [
  "/#solicitar-demo",
  "https://dinamicoperations.com/#solicitar-demo",
  "https://www.dinamicoperations.com/#solicitar-demo",
];
const blogPrimaryTargets = [
  ".blog-primary",
  ...demoHrefs.map((href) => `.marketing-blog-markdown-body a[href="${href}"]`),
];
const scopeToBlog = (selector: string) => `.marketing-blog-public main ${selector}`;

const stylesheetSelectors = {
  "src/styles/landing-shared.module.css": {
    ".section": ".blog-section",
    ".sectionInner": ".blog-frame",
    ".eyebrow": ".blog-eyebrow",
    ".title": ".blog-title",
    ".lead": ".blog-lead",
    ".btnPrimary": blogPrimaryTargets,
    ".btnGhost": ".blog-ghost",
    ".btnGhost:hover": ".blog-ghost:hover",
  },
  "src/sections/sections.module.css": {
    ".hero": ".blog-hero",
    ".heroScene": ".blog-hero",
    ".heroActions": ".blog-hero-actions",
    ".heroLeadShort": ".blog-lead",
    ".situationsSection": ".blog-surface",
    ".situationFeatureCard": ".blog-card",
    ".situationCardBody": ".blog-card-body",
    ".situationCardBody h3": ".blog-card-body .blog-card-title",
    ".situationCardBody p": ".blog-card-body .blog-card-summary",
    ".demoIndustryTags li": ".blog-chip",
  },
} as const;

export const blogFontPaths = [400, 600, 700].map(
  (weight) => `/marketing/inter-latin-${weight}-normal.woff2`,
);

export function readBlogFont(root: string, path: string): Buffer {
  return readFileSync(resolve(root, "node_modules/@fontsource/inter/files", path.split("/").at(-1)!));
}

/** Reuse the landing declarations with selectors scoped to the server-rendered blog. */
export function buildBlogStyles(root: string): string {
  const stylesheet = postcss.root();
  for (const [file, selectors] of Object.entries(stylesheetSelectors)) {
    const source = postcss.parse(readFileSync(resolve(root, file), "utf8"), { from: file });
    for (const [selector, target] of Object.entries(selectors)) {
      const rule = source.nodes.find((node) => node.type === "rule" && node.selector === selector);
      if (!rule || rule.type !== "rule") throw new Error(`Missing landing rule ${selector} in ${file}`);
      const targets = typeof target === "string" ? [target] : target;
      stylesheet.append(rule.clone({ selector: targets.map(scopeToBlog).join(", ") }));
    }
  }

  // Keep all CTA states on the same selector as the landing button declarations.
  stylesheet.append(`
${blogPrimaryTargets.map(scopeToBlog).join(", ")} {
  min-height: 44px;
  color: var(--m-ink);
  text-decoration: none;
  white-space: normal;
}

${blogPrimaryTargets.map((target) => scopeToBlog(`${target}:hover`)).join(", ")} {
  text-decoration: underline;
  text-underline-offset: 0.18em;
}
`);

  const fonts = blogFontPaths.map((path, index) => `@font-face {
  font-family: "Inter Blog";
  font-style: normal;
  font-weight: ${[400, 600, 700][index]};
  font-display: swap;
  src: url("${path}") format("woff2");
}`);
  return [...fonts, stylesheet.toString()].join("\n");
}
