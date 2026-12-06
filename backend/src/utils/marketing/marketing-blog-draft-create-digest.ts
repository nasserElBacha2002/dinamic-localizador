import { createHash } from "node:crypto";
import {
  computeBlogApprovableContentSha256,
  type BlogApprovableContent,
} from "./blog-approvable-content-sha256";

export const MARKETING_BLOG_IDEMPOTENCY_KEY_MIN = 1;
export const MARKETING_BLOG_IDEMPOTENCY_KEY_MAX = 128;

export const normalizeMarketingBlogIdempotencyKey = (raw: string | undefined): string | undefined => {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length < MARKETING_BLOG_IDEMPOTENCY_KEY_MIN) {
    throw new Error("Marketing blog idempotency key is empty.");
  }
  if (trimmed.length > MARKETING_BLOG_IDEMPOTENCY_KEY_MAX) {
    throw new Error("Marketing blog idempotency key exceeds maximum length.");
  }
  return trimmed;
};

export const computeMarketingBlogDraftCreateDigest = (
  slug: string,
  content: BlogApprovableContent,
): string => {
  const payload = {
    slug: slug.trim(),
    contentSha256: computeBlogApprovableContentSha256(content),
  };
  return createHash("sha256").update(JSON.stringify(payload), "utf8").digest("hex");
};