import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSqlLikeContainsPattern, trimRawForSqlLikeContains } from "./sql-like-pattern";

describe("sql like pattern", () => {
  it("limits escaped expansion for wildcard-heavy search", () => {
    const raw = "%".repeat(80);
    const trimmed = trimRawForSqlLikeContains(raw, 200);
    const pattern = buildSqlLikeContainsPattern(raw, 200);
    assert.ok(trimmed.length < 80);
    assert.ok(pattern.length <= 202);
  });

  it("preserves short literals", () => {
    assert.equal(trimRawForSqlLikeContains("Acme Corp", 200), "Acme Corp");
    assert.equal(buildSqlLikeContainsPattern("Acme", 200), "%Acme%");
  });
});