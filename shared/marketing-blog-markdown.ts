import { Marked, type Token } from "marked";

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const normalizeMarketingBlogMarkdownInput = (markdown: string): string =>
  markdown
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

const SAFE_URL_PROTOCOL = /^(?:https?:|mailto:)/i;

export const sanitizeMarketingBlogHref = (rawHref: string): string | null => {
  const href = rawHref.replace(/\\/g, "").trim();
  if (!href || /[\u0000-\u001F\u007F]/.test(href)) {
    return null;
  }
  if (href.startsWith("/") && !href.startsWith("//")) {
    return href;
  }
  if (SAFE_URL_PROTOCOL.test(href) && !/\s/.test(href)) {
    try {
      const parsed = new URL(href);
      if (parsed.username || parsed.password) {
        return null;
      }
    } catch {
      return null;
    }
    return href;
  }
  return null;
};

const renderPlainInlineText = (tokens: Token[] | undefined): string => {
  if (!tokens?.length) {
    return "";
  }
  return tokens
    .map((token) => {
      if (token.type === "text") {
        return escapeHtml(token.text);
      }
      if (token.type === "escape") {
        return escapeHtml(token.text);
      }
      if (token.type === "codespan") {
        return escapeHtml(token.text);
      }
      if ("tokens" in token && Array.isArray(token.tokens)) {
        return renderPlainInlineText(token.tokens as Token[]);
      }
      return "";
    })
    .join("");
};

const marketingBlogMarked = new Marked({
  gfm: true,
  breaks: true,
  async: false,
});

marketingBlogMarked.use({
  renderer: {
    html(token) {
      return escapeHtml(token.text);
    },
    link({ href, tokens, text }) {
      const safe = sanitizeMarketingBlogHref(href);
      const label = tokens?.length ? renderPlainInlineText(tokens) : escapeHtml(text);
      if (!safe) {
        return label;
      }
      return `<a href="${escapeHtml(safe)}" rel="noopener noreferrer">${label}</a>`;
    },
    image({ href, tokens, text, title }) {
      const safe = sanitizeMarketingBlogHref(href);
      const alt = tokens?.length ? renderPlainInlineText(tokens) : escapeHtml(text);
      if (!safe) {
        return alt;
      }
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
      return `<img src="${escapeHtml(safe)}" alt="${alt}" loading="lazy"${titleAttr} />`;
    },
    heading({ depth, tokens }) {
      const level = depth <= 3 ? depth : 3;
      return `<h${level}>${renderPlainInlineText(tokens)}</h${level}>`;
    },
    code({ text }) {
      return `<pre><code>${escapeHtml(text)}</code></pre>`;
    },
    codespan({ text }) {
      return `<code>${escapeHtml(text)}</code>`;
    },
  },
});

export function renderMarketingBlogMarkdownToSafeHtml(markdown: string): string {
  const normalized = normalizeMarketingBlogMarkdownInput(markdown).trim();
  if (!normalized) {
    return "";
  }
  return String(marketingBlogMarked.parse(normalized)).trim();
}