export const MARKETING_BLOG_PUBLICATION_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "UNPUBLISHED",
  "ARCHIVED",
] as const;

export type MarketingBlogPublicationStatus = (typeof MARKETING_BLOG_PUBLICATION_STATUSES)[number];

export const MARKETING_BLOG_WORKFLOW_STATUSES = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "APPROVED",
] as const;

export type MarketingBlogWorkflowStatus = (typeof MARKETING_BLOG_WORKFLOW_STATUSES)[number];

export type MarketingBlogArticle = {
  id: string;
  slug: string;
  publicationStatus: MarketingBlogPublicationStatus;
  publishedRevisionId: string | null;
  pendingRevisionId: string | null;
  publishedAt: string | null;
  publishedContentAt: string | null;
  unpublishedAt: string | null;
  archivedAt: string | null;
  slugLocked: boolean;
  createdByUserId: string | null;
  createdByCredentialId: string | null;
  createdByIntegrationIdentityId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MarketingBlogRevision = {
  id: string;
  articleId: string;
  revisionNumber: number;
  workflowStatus: MarketingBlogWorkflowStatus;
  title: string;
  summary: string | null;
  bodyMarkdown: string;
  heroImageObjectKey: string | null;
  heroImageAlt: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  contentSha256: string;
  authorUserId: string | null;
  authorCredentialId: string | null;
  submittedAt: string | null;
  changesRequestedAt: string | null;
  changesRequestedByUserId: string | null;
  changesRequestNote: string | null;
  approvedAt: string | null;
  approvedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MarketingBlogActionLog = {
  id: string;
  articleId: string;
  revisionId: string | null;
  action: string;
  result: "SUCCESS" | "DENIED" | "ERROR";
  actorUserId: string | null;
  actorCredentialId: string | null;
  createdAt: string;
};

export type MarketingBlogContentInput = {
  title: string;
  summary: string | null;
  bodyMarkdown: string;
  heroImageObjectKey: string | null;
  heroImageAlt: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
};

export type MarketingBlogCredentialStatus = "ACTIVE" | "EXPIRED" | "REVOKED";

export type MarketingBlogCredentialSummary = {
  id: string;
  name: string;
  keyPrefix: string;
  integrationIdentityId: string;
  active: boolean;
  status: MarketingBlogCredentialStatus;
  createdAt: string;
  revokedAt: string | null;
  expiresAt: string | null;
  rotatedFromCredentialId: string | null;
};