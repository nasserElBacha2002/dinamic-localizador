import { Router } from "express";
import helmet from "helmet";
import { marketingBlogPublicController } from "../controllers/marketing-blog-public.controller";
import { asyncHandler } from "../middleware/async-handler";
import {
  assignMarketingBlogCspNonce,
  marketingBlogPublicCsp,
} from "../middleware/marketing-blog-public-security";

export const marketingBlogPublicPagesRouter = Router();

const publicReferrerPolicy = helmet.referrerPolicy({ policy: "strict-origin-when-cross-origin" });

marketingBlogPublicPagesRouter.use(assignMarketingBlogCspNonce, marketingBlogPublicCsp);

marketingBlogPublicPagesRouter.get("/", publicReferrerPolicy, asyncHandler(marketingBlogPublicController.renderListPage));
marketingBlogPublicPagesRouter.get(
  "/:slug/",
  publicReferrerPolicy,
  asyncHandler(marketingBlogPublicController.renderArticlePage),
);
marketingBlogPublicPagesRouter.get(
  "/:slug",
  publicReferrerPolicy,
  asyncHandler(marketingBlogPublicController.renderArticlePage),
);