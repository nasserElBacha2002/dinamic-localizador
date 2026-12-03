import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildOperationalEmployeesBaseQuery } from "./operation-attendance.repository";

describe("operation attendance summary query semantics", () => {
  it("uses separate global and filtered queries: global has no search, filtered may include search", () => {
    const globalQuery = buildOperationalEmployeesBaseQuery(false);
    const filteredQuery = buildOperationalEmployeesBaseQuery(true);

    assert.doesNotMatch(globalQuery, /LIKE @search/);
    assert.match(filteredQuery, /LIKE @search/);
    assert.match(globalQuery, /oa\.cancelled_at IS NULL/);
    assert.match(filteredQuery, /oa\.cancelled_at IS NULL/);
    assert.match(globalQuery, /occurrence_operation\.id = ow\.operation_id/);
  });

  it("counts confirmation status from a joined operation kind, not a subquery", () => {
    const source = readFileSync(
      join(process.cwd(), "src/repositories/operations/operation-attendance.repository.ts"),
      "utf8",
    );
    const summary = source.slice(source.indexOf("COUNT(*) AS assigned"));
    assert.match(summary, /occurrence_operation\.operation_kind/);
    assert.doesNotMatch(summary, /SUM\(CASE WHEN \([\s\S]*SELECT 1/);
    assert.match(summary, /WHEN occurrence_operation\.operation_kind = N'RECURRING' THEN NULL/);
  });
});
