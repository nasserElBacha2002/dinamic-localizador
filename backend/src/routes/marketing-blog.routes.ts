import { Router } from "express";
import { marketingBlogController } from "../controllers/marketing-blog.controller";
import { asyncHandler } from "../middleware/async-handler";
import {
  authenticateMarketingBlog,
  requireMarketingBlogActor,
} from "../middleware/authenticate-marketing-blog";
import { validate } from "../middleware/validate";
import {
  createMarketingBlogCredentialSchema,
  rotateMarketingBlogCredentialSchema,
  createMarketingBlogDraftSchema,
  listMarketingBlogArticlesQuerySchema,
  listMarketingBlogArticleTimelineQuerySchema,
  listMarketingBlogRevisionsQuerySchema,
  marketingBlogArticleIdParamsSchema,
  marketingBlogCredentialIdParamsSchema,
  marketingBlogInspectRevisionSchema,
  marketingBlogRequestChangesSchema,
  marketingBlogRevisionParamsSchema,
  startMarketingBlogDraftSchema,
  updateMarketingBlogDraftSchema,
  uploadMarketingBlogMediaSchema,
} from "../schemas/marketing-blog.schema";

export const marketingBlogRouter = Router();

marketingBlogRouter.use(authenticateMarketingBlog);
marketingBlogRouter.use(requireMarketingBlogActor);

marketingBlogRouter.get("/capabilities", asyncHandler(marketingBlogController.getCapabilities));

marketingBlogRouter.get(
  "/articles",
  validate(listMarketingBlogArticlesQuerySchema, "query"),
  asyncHandler(marketingBlogController.listArticles),
);

marketingBlogRouter.post(
  "/articles",
  validate(createMarketingBlogDraftSchema),
  asyncHandler(marketingBlogController.createDraft),
);

marketingBlogRouter.get(
  "/articles/:articleId",
  validate(marketingBlogArticleIdParamsSchema, "params"),
  asyncHandler(marketingBlogController.getArticle),
);

marketingBlogRouter.post(
  "/articles/:articleId/media",
  validate(marketingBlogArticleIdParamsSchema, "params"),
  validate(uploadMarketingBlogMediaSchema),
  asyncHandler(marketingBlogController.uploadArticleMedia),
);

marketingBlogRouter.get(
  "/articles/:articleId/revisions/:revisionId",
  validate(marketingBlogRevisionParamsSchema, "params"),
  asyncHandler(marketingBlogController.getRevision),
);

marketingBlogRouter.patch(
  "/articles/:articleId/revisions/:revisionId/draft",
  validate(marketingBlogRevisionParamsSchema, "params"),
  validate(updateMarketingBlogDraftSchema),
  asyncHandler(marketingBlogController.updateDraft),
);

marketingBlogRouter.post(
  "/articles/:articleId/drafts",
  validate(marketingBlogArticleIdParamsSchema, "params"),
  validate(startMarketingBlogDraftSchema),
  asyncHandler(marketingBlogController.startDraftAfterPublished),
);

marketingBlogRouter.post(
  "/articles/:articleId/revisions/:revisionId/submit-review",
  validate(marketingBlogRevisionParamsSchema, "params"),
  validate(marketingBlogInspectRevisionSchema),
  asyncHandler(marketingBlogController.submitReview),
);

marketingBlogRouter.post(
  "/articles/:articleId/revisions/:revisionId/request-changes",
  validate(marketingBlogRevisionParamsSchema, "params"),
  validate(marketingBlogRequestChangesSchema),
  asyncHandler(marketingBlogController.requestChanges),
);

marketingBlogRouter.post(
  "/articles/:articleId/revisions/:revisionId/approve-publish",
  validate(marketingBlogRevisionParamsSchema, "params"),
  validate(marketingBlogInspectRevisionSchema),
  asyncHandler(marketingBlogController.approveAndPublish),
);

marketingBlogRouter.post(
  "/articles/:articleId/unpublish",
  validate(marketingBlogArticleIdParamsSchema, "params"),
  asyncHandler(marketingBlogController.unpublish),
);

marketingBlogRouter.post(
  "/articles/:articleId/archive",
  validate(marketingBlogArticleIdParamsSchema, "params"),
  asyncHandler(marketingBlogController.archive),
);

marketingBlogRouter.get(
  "/articles/:articleId/revisions",
  validate(marketingBlogArticleIdParamsSchema, "params"),
  validate(listMarketingBlogRevisionsQuerySchema, "query"),
  asyncHandler(marketingBlogController.listRevisions),
);

marketingBlogRouter.get(
  "/articles/:articleId/action-logs",
  validate(marketingBlogArticleIdParamsSchema, "params"),
  validate(listMarketingBlogArticleTimelineQuerySchema, "query"),
  asyncHandler(marketingBlogController.listActionLogs),
);

marketingBlogRouter.get("/integration-credentials", asyncHandler(marketingBlogController.listCredentials));

marketingBlogRouter.post(
  "/integration-credentials",
  validate(createMarketingBlogCredentialSchema),
  asyncHandler(marketingBlogController.createCredential),
);

marketingBlogRouter.post(
  "/integration-credentials/:credentialId/revoke",
  validate(marketingBlogCredentialIdParamsSchema, "params"),
  asyncHandler(marketingBlogController.revokeCredential),
);

marketingBlogRouter.post(
  "/integration-credentials/:credentialId/rotate",
  validate(marketingBlogCredentialIdParamsSchema, "params"),
  validate(rotateMarketingBlogCredentialSchema),
  asyncHandler(marketingBlogController.rotateCredential),
);