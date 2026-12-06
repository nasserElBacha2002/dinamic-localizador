import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMarketingBlogIntegrationApiEnabled } from "./marketing-blog-integration-api";

describe("marketing blog integration API gate", () => {
  it("honours explicit process.env false to disable integration at runtime", () => {
    const previous = process.env.MARKETING_BLOG_INTEGRATION_API_ENABLED;
    process.env.MARKETING_BLOG_INTEGRATION_API_ENABLED = "false";
    try {
      assert.equal(isMarketingBlogIntegrationApiEnabled(), false);
    } finally {
      if (previous === undefined) {
        delete process.env.MARKETING_BLOG_INTEGRATION_API_ENABLED;
      } else {
        process.env.MARKETING_BLOG_INTEGRATION_API_ENABLED = previous;
      }
    }
  });
});