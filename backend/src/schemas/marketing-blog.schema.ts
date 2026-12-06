import { z } from "zod";
import { MARKETING_BLOG_PUBLICATION_STATUSES } from "../types/marketing-blog";

const slugSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const marketingBlogContentSchema = z
  .object({
    title: z.string().min(1).max(300),
    summary: z.string().max(1000).nullable(),
    bodyMarkdown: z.string().min(1).max(200_000),
    heroImageObjectKey: z.string().max(512).nullable(),
    heroImageAlt: z.string().max(300).nullable(),
    metaTitle: z.string().max(120).nullable(),
    metaDescription: z.string().max(320).nullable(),
  })
  .strict();

export const createMarketingBlogDraftSchema = z
  .object({
    slug: slugSchema,
    content: marketingBlogContentSchema,
  })
  .strict();

export const updateMarketingBlogDraftSchema = z
  .object({
    content: marketingBlogContentSchema,
    expectedContentSha256: z.string().length(64).regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export const startMarketingBlogDraftSchema = z
  .object({
    content: marketingBlogContentSchema,
  })
  .strict();

export const marketingBlogInspectRevisionSchema = z
  .object({
    expectedContentSha256: z.string().length(64).regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export const marketingBlogRequestChangesSchema = marketingBlogInspectRevisionSchema.extend({
  note: z.string().min(1).max(2000),
});

export const marketingBlogArticleIdParamsSchema = z.object({
  articleId: z.string().uuid(),
});

export const marketingBlogRevisionParamsSchema = z.object({
  articleId: z.string().uuid(),
  revisionId: z.string().uuid(),
});

export const createMarketingBlogCredentialSchema = z
  .object({
    name: z.string().min(1).max(120),
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export const rotateMarketingBlogCredentialSchema = z
  .object({
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export const marketingBlogCredentialIdParamsSchema = z.object({
  credentialId: z.string().uuid(),
});

export const uploadMarketingBlogMediaSchema = z
  .object({
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    dataBase64: z.string().min(1).max(7_500_000),
  })
  .strict();

export const listMarketingBlogArticlesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  slugPrefix: z.string().max(120).optional(),
  publicationStatus: z.enum(MARKETING_BLOG_PUBLICATION_STATUSES).optional(),
});

export const listMarketingBlogArticleTimelineQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const listMarketingBlogRevisionsQuerySchema = listMarketingBlogArticleTimelineQuerySchema.extend({
  workflowStatus: z.enum(["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "APPROVED"]).optional(),
});