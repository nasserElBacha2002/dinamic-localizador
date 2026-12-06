export type MarketingBlogSitemapEntry = {
  loc: string;
  lastmod: string | null;
};

const escapeXml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const formatSitemapLastmod = (isoTimestamp: string | null): string | null => {
  if (!isoTimestamp?.trim()) {
    return null;
  }
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString().slice(0, 10);
};

export const buildMarketingBlogSitemapEntries = (input: {
  publicOrigin: string;
  articles: Array<{ slug: string; publishedAt: string | null; publishedContentAt: string | null }>;
}): MarketingBlogSitemapEntry[] => {
  const origin = input.publicOrigin.replace(/\/$/, "");
  const entries: MarketingBlogSitemapEntry[] = [
    {
      loc: `${origin}/blog/`,
      lastmod: null,
    },
  ];

  for (const article of input.articles) {
    const lastmod = formatSitemapLastmod(article.publishedContentAt ?? article.publishedAt);
    entries.push({
      loc: `${origin}/blog/${encodeURIComponent(article.slug)}/`,
      lastmod,
    });
  }

  const latestArticleLastmod = input.articles
    .map((article) => formatSitemapLastmod(article.publishedContentAt ?? article.publishedAt))
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  if (latestArticleLastmod) {
    entries[0] = { ...entries[0], lastmod: latestArticleLastmod };
  }

  return entries;
};

export const renderMarketingBlogSitemapXml = (entries: MarketingBlogSitemapEntry[]): string => {
  const body = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : "";
      return `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>${lastmod}\n  </url>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
};