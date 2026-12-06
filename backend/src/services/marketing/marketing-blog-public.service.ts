import { AppError } from "../../errors/app-error";
import { marketingBlogRevisionRepository } from "../../repositories/marketing/marketing-blog-revision.repository";
import type { MarketingBlogPublicArticleRevision } from "../../types/marketing-blog";
import {
  buildMarketingBlogSitemapEntries,
  renderMarketingBlogSitemapXml,
} from "../../utils/marketing/marketing-blog-sitemap";
import { resolveMarketingWebsitePublicOrigin } from "../../utils/marketing/marketing-blog-public-origin";

export const marketingBlogPublicService = {
  async listPublishedArticles(options: {
    limit: number;
    offset: number;
  }): Promise<{ total: number; items: MarketingBlogPublicArticleRevision[] }> {
    return marketingBlogRevisionRepository.listPublishedApproved(options);
  },

  async getPublishedArticleBySlug(
    slug: string,
  ): Promise<MarketingBlogPublicArticleRevision> {
    const article = await marketingBlogRevisionRepository.findPublishedApprovedBySlug(slug);
    if (!article) {
      throw new AppError(404, "MARKETING_BLOG_NOT_FOUND", "Artículo no encontrado.");
    }
    return article;
  },

  async renderPublishedSitemapXml(): Promise<string> {
    const articles = await marketingBlogRevisionRepository.listPublishedApprovedForSitemap();
    const entries = buildMarketingBlogSitemapEntries({
      publicOrigin: resolveMarketingWebsitePublicOrigin(),
      articles,
    });
    return renderMarketingBlogSitemapXml(entries);
  },
};