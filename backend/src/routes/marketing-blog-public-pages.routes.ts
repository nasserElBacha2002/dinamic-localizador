import { Router } from "express";
import { marketingBlogPublicController } from "../controllers/marketing-blog-public.controller";
import { asyncHandler } from "../middleware/async-handler";

export const marketingBlogPublicPagesRouter = Router();

marketingBlogPublicPagesRouter.get("/", asyncHandler(marketingBlogPublicController.renderListPage));
marketingBlogPublicPagesRouter.get(
  "/:slug/",
  asyncHandler(marketingBlogPublicController.renderArticlePage),
);
marketingBlogPublicPagesRouter.get(
  "/:slug",
  asyncHandler(marketingBlogPublicController.renderArticlePage),
);