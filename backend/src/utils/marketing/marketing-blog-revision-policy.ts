import type { MarketingBlogWorkflowStatus } from "../../types/marketing-blog";

export const MARKETING_BLOG_PRIVATE_EDITABLE_WORKFLOW_STATUSES = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
] as const satisfies readonly MarketingBlogWorkflowStatus[];

/** Private CMS edits: never touch the live published revision row or APPROVED revisions. */
export const isPrivateEditableRevision = (input: {
  revisionId: string;
  workflowStatus: MarketingBlogWorkflowStatus;
  publishedRevisionId: string | null;
}): boolean => {
  if (input.publishedRevisionId && input.revisionId === input.publishedRevisionId) {
    return false;
  }
  if (input.workflowStatus === "APPROVED") {
    return false;
  }
  return true;
};