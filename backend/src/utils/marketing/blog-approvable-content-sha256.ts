import { createHash } from "node:crypto";

export type BlogApprovableContent = {
  title: string;
  summary: string | null;
  bodyMarkdown: string;
  heroImageObjectKey: string | null;
  heroImageAlt: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
};

/**
 * Canonical JSON for SHA-256 (field order fixed, null distinct from "").
 * Max lengths align with dbo.marketing_blog_article_revisions columns.
 */
export function canonicalizeBlogApprovableContent(content: BlogApprovableContent): string {
  const payload = {
    title: content.title,
    summary: content.summary,
    bodyMarkdown: content.bodyMarkdown,
    heroImageObjectKey: content.heroImageObjectKey,
    heroImageAlt: content.heroImageAlt,
    metaTitle: content.metaTitle,
    metaDescription: content.metaDescription,
  };
  return JSON.stringify(payload);
}

export function computeBlogApprovableContentSha256(content: BlogApprovableContent): string {
  return createHash("sha256").update(canonicalizeBlogApprovableContent(content), "utf8").digest("hex");
}