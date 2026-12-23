import { apiClient } from "./client";
import type {
  MarketingBlogActionLog,
  MarketingBlogArticle,
  MarketingBlogContentInput,
  MarketingBlogCredentialSummary,
  MarketingBlogPublicationStatus,
  MarketingBlogRevision,
} from "../types/marketing-blog";

export type MarketingBlogArticleListResponse = {
  items: MarketingBlogArticle[];
  total: number;
};

export type MarketingBlogArticleDetailResponse = {
  article: MarketingBlogArticle;
  pendingRevision: MarketingBlogRevision | null;
  publishedRevision: MarketingBlogRevision | null;
};

export type MarketingBlogCapabilities = {
  isPublisher: boolean;
};

export async function getMarketingBlogCapabilities(): Promise<MarketingBlogCapabilities> {
  const { data } = await apiClient.get<{ data: MarketingBlogCapabilities }>(
    "platform/marketing/blog/capabilities",
  );
  return data.data;
}

export async function listMarketingBlogArticles(params: {
  limit: number;
  offset: number;
  slugPrefix?: string;
  publicationStatus?: MarketingBlogPublicationStatus;
}): Promise<MarketingBlogArticleListResponse> {
  const { data } = await apiClient.get<{ data: MarketingBlogArticleListResponse }>(
    "platform/marketing/blog/articles",
    { params },
  );
  return data.data;
}

export async function getMarketingBlogArticle(articleId: string): Promise<MarketingBlogArticleDetailResponse> {
  const { data } = await apiClient.get<{ data: MarketingBlogArticleDetailResponse }>(
    `platform/marketing/blog/articles/${articleId}`,
  );
  return data.data;
}

export async function createMarketingBlogDraft(input: {
  slug: string;
  content: MarketingBlogContentInput;
  idempotencyKey?: string;
}): Promise<{ article: MarketingBlogArticle; revision: MarketingBlogRevision }> {
  const { data } = await apiClient.post<{
    data: { article: MarketingBlogArticle; revision: MarketingBlogRevision };
  }>("platform/marketing/blog/articles", input, {
    headers: input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : undefined,
  });
  return data.data;
}

export async function updateMarketingBlogDraft(input: {
  articleId: string;
  revisionId: string;
  expectedContentSha256: string;
  content: MarketingBlogContentInput;
}): Promise<MarketingBlogRevision> {
  const { data } = await apiClient.patch<{ data: MarketingBlogRevision }>(
    `platform/marketing/blog/articles/${input.articleId}/revisions/${input.revisionId}/draft`,
    {
      content: input.content,
      expectedContentSha256: input.expectedContentSha256,
    },
  );
  return data.data;
}

export async function startMarketingBlogDraftAfterPublished(input: {
  articleId: string;
  content: MarketingBlogContentInput;
}): Promise<MarketingBlogRevision> {
  const { data } = await apiClient.post<{ data: MarketingBlogRevision }>(
    `platform/marketing/blog/articles/${input.articleId}/drafts`,
    { content: input.content },
  );
  return data.data;
}

export async function submitMarketingBlogReview(input: {
  articleId: string;
  revisionId: string;
  expectedContentSha256: string;
}): Promise<MarketingBlogRevision> {
  const { data } = await apiClient.post<{ data: MarketingBlogRevision }>(
    `platform/marketing/blog/articles/${input.articleId}/revisions/${input.revisionId}/submit-review`,
    { expectedContentSha256: input.expectedContentSha256 },
  );
  return data.data;
}

export async function requestMarketingBlogChanges(input: {
  articleId: string;
  revisionId: string;
  expectedContentSha256: string;
  note: string;
}): Promise<MarketingBlogRevision> {
  const { data } = await apiClient.post<{ data: MarketingBlogRevision }>(
    `platform/marketing/blog/articles/${input.articleId}/revisions/${input.revisionId}/request-changes`,
    {
      expectedContentSha256: input.expectedContentSha256,
      note: input.note,
    },
  );
  return data.data;
}

export async function approveMarketingBlogRevision(input: {
  articleId: string;
  revisionId: string;
  expectedContentSha256: string;
}): Promise<unknown> {
  const { data } = await apiClient.post<{ data: unknown }>(
    `platform/marketing/blog/articles/${input.articleId}/revisions/${input.revisionId}/approve-publish`,
    { expectedContentSha256: input.expectedContentSha256 },
  );
  return data.data;
}

export async function unpublishMarketingBlogArticle(articleId: string): Promise<MarketingBlogArticle> {
  const { data } = await apiClient.post<{ data: MarketingBlogArticle }>(
    `platform/marketing/blog/articles/${articleId}/unpublish`,
  );
  return data.data;
}

export async function archiveMarketingBlogArticle(articleId: string): Promise<MarketingBlogArticle> {
  const { data } = await apiClient.post<{ data: MarketingBlogArticle }>(
    `platform/marketing/blog/articles/${articleId}/archive`,
  );
  return data.data;
}

export async function getMarketingBlogRevision(
  articleId: string,
  revisionId: string,
): Promise<MarketingBlogRevision> {
  const { data } = await apiClient.get<{ data: MarketingBlogRevision }>(
    `platform/marketing/blog/articles/${articleId}/revisions/${revisionId}`,
  );
  return data.data;
}

type MarketingBlogRevisionSummary = Omit<MarketingBlogRevision, "bodyMarkdown">;

export async function listMarketingBlogRevisions(
  articleId: string,
  params: { limit: number; offset: number },
): Promise<{ items: MarketingBlogRevisionSummary[]; total: number }> {
  const { data } = await apiClient.get<{ data: { items: MarketingBlogRevisionSummary[]; total: number } }>(
    `platform/marketing/blog/articles/${articleId}/revisions`,
    { params },
  );
  return data.data;
}

export async function listMarketingBlogActionLogs(
  articleId: string,
  params: { limit: number; offset: number },
): Promise<{ items: MarketingBlogActionLog[]; total: number }> {
  const { data } = await apiClient.get<{ data: { items: MarketingBlogActionLog[]; total: number } }>(
    `platform/marketing/blog/articles/${articleId}/action-logs`,
    { params },
  );
  return data.data;
}

export async function listMarketingBlogCredentials(): Promise<MarketingBlogCredentialSummary[]> {
  const { data } = await apiClient.get<{ data: MarketingBlogCredentialSummary[] }>(
    "platform/marketing/blog/integration-credentials",
  );
  return data.data;
}

export async function createMarketingBlogCredential(input: {
  name: string;
  expiresAt?: string | null;
}): Promise<{ credential: { id: string; name: string; keyPrefix: string }; apiKey: string }> {
  const { data } = await apiClient.post<{
    data: { credential: { id: string; name: string; keyPrefix: string }; apiKey: string };
  }>("platform/marketing/blog/integration-credentials", input);
  return data.data;
}

export async function revokeMarketingBlogCredential(credentialId: string): Promise<void> {
  await apiClient.post(`platform/marketing/blog/integration-credentials/${credentialId}/revoke`);
}

export async function uploadMarketingBlogArticleMedia(
  articleId: string,
  input: { contentType: "image/jpeg" | "image/png" | "image/webp"; dataBase64: string },
): Promise<{ objectKey: string }> {
  const { data } = await apiClient.post<{ data: { objectKey: string } }>(
    `platform/marketing/blog/articles/${articleId}/media`,
    input,
  );
  return data.data;
}

export async function rotateMarketingBlogCredential(
  credentialId: string,
  expiresAt?: string | null,
): Promise<{ credential: { id: string; name: string; keyPrefix: string }; apiKey: string }> {
  const { data } = await apiClient.post<{
    data: { credential: { id: string; name: string; keyPrefix: string }; apiKey: string };
  }>(`platform/marketing/blog/integration-credentials/${credentialId}/rotate`, {
    expiresAt: expiresAt ?? null,
  });
  return data.data;
}