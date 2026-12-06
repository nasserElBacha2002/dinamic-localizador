import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MARKETING_BLOG_MAX_OFFSET,
  normalizeMarketingBlogPagination,
} from "./marketing-blog-pagination";

describe("marketing blog pagination", () => {
  it("clamps limit and normalizes offset", () => {
    assert.deepEqual(normalizeMarketingBlogPagination({ limit: 0, offset: -3 }), {
      limit: 1,
      offset: 0,
    });
    assert.deepEqual(normalizeMarketingBlogPagination({ limit: 500, offset: 2.9 }), {
      limit: 100,
      offset: 2,
    });
    assert.deepEqual(
      normalizeMarketingBlogPagination({ limit: 10, offset: MARKETING_BLOG_MAX_OFFSET + 50 }),
      { limit: 10, offset: MARKETING_BLOG_MAX_OFFSET },
    );
  });
});