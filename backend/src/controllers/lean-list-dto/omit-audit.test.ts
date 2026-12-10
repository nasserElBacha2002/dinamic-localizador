import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { omitAudit } from "./omit-audit";

describe("omitAudit (controller scope)", () => {
  it("removes default audit fields without mutating the source", () => {
    const source = {
      id: "1",
      name: "Test",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      createdBy: "u1",
      updatedBy: "u2",
    };

    const projected = omitAudit(source);

    assert.deepEqual(projected, { id: "1", name: "Test" });
    assert.equal(source.createdAt, "2026-01-01T00:00:00.000Z");
    assert.notEqual(projected, source);
  });

  it("preserves explicitly requested audit fields", () => {
    const source = {
      id: "1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    const projected = omitAudit(source, { preserve: ["createdAt"] });
    assert.deepEqual(projected, { id: "1", createdAt: source.createdAt });
    assert.equal("updatedAt" in projected, false);
  });

  it("does not recurse into nested objects", () => {
    const nested = { createdAt: "keep-me" };
    const source = { id: "1", createdAt: "drop-me", child: nested };
    const projected = omitAudit(source);
    assert.deepEqual(projected, { id: "1", child: nested });
    assert.equal((projected as { child: { createdAt: string } }).child.createdAt, "keep-me");
  });
});