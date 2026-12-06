import { AppError } from "../../errors/app-error";
import { marketingBlogRevisionRepository } from "../../repositories/marketing/marketing-blog-revision.repository";
import type { MarketingBlogPublicArticleRevision } from "../../types/marketing-blog";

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
};