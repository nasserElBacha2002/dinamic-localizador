import { Marked } from "marked";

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
    link({ href, text }) {
      const safe = sanitizeMarketingBlogHref(href);
      if (!safe) {
        return escapeHtml(text);
      }
      return `<a href="${escapeHtml(safe)}" rel="noopener noreferrer">${text}</a>`;
    },
    heading({ depth, text }) {
      const level = depth <= 3 ? depth : 3;
      return `<h${level}>${text}</h${level}>`;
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