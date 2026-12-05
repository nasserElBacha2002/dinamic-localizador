import type { MarketingBlogArticle, MarketingBlogRevision } from "../../types/marketing-blog";

export type MarketingBlogBotArticleView = {
  id: string;
  slug: string;
  publicationStatus: MarketingBlogArticle["publicationStatus"];
  pendingRevisionId: string | null;
  publishedRevisionId: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export const toMarketingBlogBotRevisionView = (
  revision: MarketingBlogRevision,
): Pick<
  MarketingBlogRevision,
  | "id"
  | "articleId"
  | "revisionNumber"
  | "workflowStatus"
  | "title"
  | "summary"
  | "bodyMarkdown"
  | "heroImageObjectKey"
  | "heroImageAlt"
  | "metaTitle"
  | "metaDescription"
  | "contentSha256"
  | "createdAt"
  | "updatedAt"
> => ({
  id: revision.id,
  articleId: revision.articleId,
  revisionNumber: revision.revisionNumber,
  workflowStatus: revision.workflowStatus,
  title: revision.title,
  summary: revision.summary,
  bodyMarkdown: revision.bodyMarkdown,
  heroImageObjectKey: revision.heroImageObjectKey,
  heroImageAlt: revision.heroImageAlt,
  metaTitle: revision.metaTitle,
  metaDescription: revision.metaDescription,
  contentSha256: revision.contentSha256,
  createdAt: revision.createdAt,
  updatedAt: revision.updatedAt,
});

export const toMarketingBlogBotArticleView = (
  article: MarketingBlogArticle,
  revisionIds?: {
    pendingRevisionId?: string | null;
    publishedRevisionId?: string | null;
  },
): MarketingBlogBotArticleView => ({
  id: article.id,
  slug: article.slug,
  publicationStatus: article.publicationStatus,
  pendingRevisionId: revisionIds?.pendingRevisionId ?? article.pendingRevisionId,
  publishedRevisionId: revisionIds?.publishedRevisionId ?? article.publishedRevisionId,
  publishedAt: article.publishedAt,
  createdAt: article.createdAt,
  updatedAt: article.updatedAt,
});