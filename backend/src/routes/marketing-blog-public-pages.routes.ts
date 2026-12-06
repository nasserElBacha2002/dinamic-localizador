import { Router } from "express";
import { marketingBlogPublicController } from "../controllers/marketing-blog-public.controller";
import { asyncHandler } from "../middleware/async-handler";
import {
  assignMarketingBlogCspNonce,
  marketingBlogPublicCsp,
} from "../middleware/marketing-blog-public-security";

export const marketingBlogPublicPagesRouter = Router();

marketingBlogPublicPagesRouter.use(assignMarketingBlogCspNonce, marketingBlogPublicCsp);

marketingBlogPublicPagesRouter.get("/", asyncHandler(marketingBlogPublicController.renderListPage));
marketingBlogPublicPagesRouter.get(
  "/:slug/",
  asyncHandler(marketingBlogPublicController.renderArticlePage),
);
marketingBlogPublicPagesRouter.get(
  "/:slug",
  asyncHandler(marketingBlogPublicController.renderArticlePage),
);