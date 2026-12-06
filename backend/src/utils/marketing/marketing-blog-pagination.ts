export const MARKETING_BLOG_MAX_PAGE_SIZE = 100;

/** SQL Server OFFSET must fit a signed 32-bit integer in many driver paths (F20). */
export const MARKETING_BLOG_MAX_OFFSET = 2_147_483_647;

export const normalizeMarketingBlogPagination = (input: {
  limit: number;
  offset: number;
}): { limit: number; offset: number } => {
  const rawLimit = Number.isFinite(input.limit) ? Math.trunc(input.limit) : 1;
  const rawOffset = Number.isFinite(input.offset) ? Math.trunc(input.offset) : 0;
  const limit = Math.min(Math.max(rawLimit, 1), MARKETING_BLOG_MAX_PAGE_SIZE);
  let offset = Math.max(rawOffset, 0);
  offset = Math.min(offset, MARKETING_BLOG_MAX_OFFSET);
  return { limit, offset };
};