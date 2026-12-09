import type { MarketingBlogContentInput } from "../../../types/marketing-blog";

const BRAND_TITLE_SUFFIX = " | Dinamic Operations";
const SEO_TITLE_RECOMMENDED_MAX = 60;

function coerceOptionalText(value: string | null | undefined): string {
  if (typeof value === "string") {
    return value;
  }
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
}

/** Public <title> candidate: meta título trimmed, else título del artículo. */
export function resolveMarketingBlogPublicSeoTitle(content: MarketingBlogContentInput): string {
  const metaTitle = coerceOptionalText(content.metaTitle).trim();
  if (metaTitle) {
    return metaTitle;
  }
  return coerceOptionalText(content.title).trim();
}

export function countMarketingBlogPublicSeoTitleLength(content: MarketingBlogContentInput): number {
  const seoTitle = resolveMarketingBlogPublicSeoTitle(content);
  return Array.from(`${seoTitle}${BRAND_TITLE_SUFFIX}`).length;
}

export function marketingBlogPublicSeoTitleDescription(content: MarketingBlogContentInput): string {
  const length = countMarketingBlogPublicSeoTitleLength(content);
  if (length > SEO_TITLE_RECOMMENDED_MAX) {
    return `El título público tiene ${length}/${SEO_TITLE_RECOMMENDED_MAX} caracteres con el sufijo de marca. Acortá el meta título.`;
  }
  return `${length}/${SEO_TITLE_RECOMMENDED_MAX} caracteres con el sufijo de marca incluido.`;
}

export const marketingBlogSeoTitleLimits = {
  brandTitleSuffix: BRAND_TITLE_SUFFIX,
  recommendedMax: SEO_TITLE_RECOMMENDED_MAX,
} as const;