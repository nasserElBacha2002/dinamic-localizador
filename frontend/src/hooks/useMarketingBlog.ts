import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  approveMarketingBlogRevision,
  archiveMarketingBlogArticle,
  createMarketingBlogCredential,
  createMarketingBlogDraft,
  getMarketingBlogArticle,
  getMarketingBlogCapabilities,
  listMarketingBlogActionLogs,
  listMarketingBlogArticles,
  listMarketingBlogCredentials,
  listMarketingBlogRevisions,
  requestMarketingBlogChanges,
  revokeMarketingBlogCredential,
  rotateMarketingBlogCredential,
  startMarketingBlogDraftAfterPublished,
  submitMarketingBlogReview,
  unpublishMarketingBlogArticle,
  updateMarketingBlogDraft,
  uploadMarketingBlogArticleMedia,
} from "../api/marketing-blog.api";
import type { MarketingBlogPublicationStatus } from "../types/marketing-blog";

const keys = {
  articles: (params: Record<string, unknown>) => ["marketing-blog", "articles", params] as const,
  article: (articleId: string) => ["marketing-blog", "article", articleId] as const,
  logs: (articleId: string, params: { limit: number; offset: number }) =>
    ["marketing-blog", "logs", articleId, params] as const,
  revisions: (articleId: string, params: { limit: number; offset: number }) =>
    ["marketing-blog", "revisions", articleId, params] as const,
  credentials: () => ["marketing-blog", "credentials"] as const,
  capabilities: () => ["marketing-blog", "capabilities"] as const,
};

export function useMarketingBlogCapabilities(enabled: boolean) {
  return useQuery({
    queryKey: keys.capabilities(),
    queryFn: getMarketingBlogCapabilities,
    enabled,
  });
}

export function useMarketingBlogArticles(
  params: {
    limit: number;
    offset: number;
    slugPrefix?: string;
    publicationStatus?: MarketingBlogPublicationStatus;
  },
  enabled: boolean,
) {
  return useQuery({
    queryKey: keys.articles(params),
    queryFn: () => listMarketingBlogArticles(params),
    enabled,
  });
}

export function useMarketingBlogArticle(articleId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: keys.article(articleId ?? ""),
    queryFn: () => getMarketingBlogArticle(articleId!),
    enabled: enabled && Boolean(articleId),
    refetchOnWindowFocus: false,
  });
}

export function useMarketingBlogActionLogs(
  articleId: string | undefined,
  params: { limit: number; offset: number },
  enabled: boolean,
) {
  return useQuery({
    queryKey: keys.logs(articleId ?? "", params),
    queryFn: () => listMarketingBlogActionLogs(articleId!, params),
    enabled: enabled && Boolean(articleId),
    refetchOnWindowFocus: false,
  });
}

export function useMarketingBlogRevisions(
  articleId: string | undefined,
  params: { limit: number; offset: number },
  enabled: boolean,
) {
  return useQuery({
    queryKey: keys.revisions(articleId ?? "", params),
    queryFn: () => listMarketingBlogRevisions(articleId!, params),
    enabled: enabled && Boolean(articleId),
    refetchOnWindowFocus: false,
  });
}

export function useMarketingBlogCredentials(enabled: boolean) {
  return useQuery({
    queryKey: keys.credentials(),
    queryFn: listMarketingBlogCredentials,
    enabled,
  });
}

export function useMarketingBlogMutations() {
  const queryClient = useQueryClient();
  const invalidateArticle = async (articleId: string) => {
    await queryClient.invalidateQueries({ queryKey: keys.article(articleId) });
    await queryClient.invalidateQueries({ queryKey: ["marketing-blog", "logs", articleId] });
    await queryClient.invalidateQueries({ queryKey: ["marketing-blog", "revisions", articleId] });
    await queryClient.invalidateQueries({ queryKey: ["marketing-blog", "articles"] });
  };

  return {
    createDraft: useMutation({
      mutationFn: createMarketingBlogDraft,
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: ["marketing-blog", "articles"] });
      },
    }),
    updateDraft: useMutation({
      mutationFn: updateMarketingBlogDraft,
      onSuccess: async (_, variables) => invalidateArticle(variables.articleId),
    }),
    uploadMedia: useMutation({
      mutationFn: ({
        articleId,
        contentType,
        dataBase64,
      }: {
        articleId: string;
        contentType: "image/jpeg" | "image/png" | "image/webp";
        dataBase64: string;
      }) => uploadMarketingBlogArticleMedia(articleId, { contentType, dataBase64 }),
    }),
    startDraft: useMutation({
      mutationFn: startMarketingBlogDraftAfterPublished,
      onSuccess: async (_, variables) => invalidateArticle(variables.articleId),
    }),
    submitReview: useMutation({
      mutationFn: submitMarketingBlogReview,
      onSuccess: async (_, variables) => invalidateArticle(variables.articleId),
    }),
    requestChanges: useMutation({
      mutationFn: requestMarketingBlogChanges,
      onSuccess: async (_, variables) => invalidateArticle(variables.articleId),
    }),
    approve: useMutation({
      mutationFn: approveMarketingBlogRevision,
      onSuccess: async (_, variables) => invalidateArticle(variables.articleId),
    }),
    unpublish: useMutation({
      mutationFn: unpublishMarketingBlogArticle,
      onSuccess: async (_, articleId) => invalidateArticle(articleId),
    }),
    archive: useMutation({
      mutationFn: archiveMarketingBlogArticle,
      onSuccess: async (_, articleId) => invalidateArticle(articleId),
    }),
    createCredential: useMutation({
      mutationFn: createMarketingBlogCredential,
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: keys.credentials() });
      },
    }),
    revokeCredential: useMutation({
      mutationFn: revokeMarketingBlogCredential,
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: keys.credentials() });
      },
    }),
    rotateCredential: useMutation({
      mutationFn: ({ credentialId, expiresAt }: { credentialId: string; expiresAt?: string | null }) =>
        rotateMarketingBlogCredential(credentialId, expiresAt),
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: keys.credentials() });
      },
    }),
  };
}