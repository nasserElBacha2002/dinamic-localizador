import { Router } from "express";
import { marketingBlogPublicController } from "../controllers/marketing-blog-public.controller";
import { asyncHandler } from "../middleware/async-handler";

export const marketingBlogPublicApiRouter = Router();

marketingBlogPublicApiRouter.get("/sitemap.xml", asyncHandler(marketingBlogPublicController.renderSitemapXml));
marketingBlogPublicApiRouter.get("/articles", asyncHandler(marketingBlogPublicController.listArticlesJson));
marketingBlogPublicApiRouter.get(
  "/articles/:slug",
  asyncHandler(marketingBlogPublicController.getArticleJson),
);
marketingBlogPublicApiRouter.get("/media", asyncHandler(marketingBlogPublicController.streamPublicMedia));