import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeMarketingWebsitePublicOriginInput } from "./marketing-website-public-origin-validation";

describe("marketing website public origin", () => {
  it("accepts http origins in non-production", () => {
    assert.equal(
      normalizeMarketingWebsitePublicOriginInput("http://127.0.0.1:8085", "development"),
      "http://127.0.0.1:8085",
    );
  });

  it("rejects paths, credentials, query and fragment", () => {
    const invalid = [
      "https://dinamicoperations.com/blog",
      "https://user:pass@dinamicoperations.com",
      "https://dinamicoperations.com?x=1",
      "https://dinamicoperations.com#frag",
    ];
    for (const value of invalid) {
      assert.throws(() => normalizeMarketingWebsitePublicOriginInput(value, "development"));
    }
  });

  it("requires HTTPS in production", () => {
    assert.throws(() =>
      normalizeMarketingWebsitePublicOriginInput("http://dinamicoperations.com", "production"),
    );
    assert.equal(
      normalizeMarketingWebsitePublicOriginInput("https://dinamicoperations.com/", "production"),
      "https://dinamicoperations.com",
    );
  });
});