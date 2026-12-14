import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

describe("billing-financial-notification.repository recipient SQL", () => {
  const source = readFileSync(
    join(process.cwd(), "src/repositories/billing/billing-financial-notification.repository.ts"),
    "utf8",
  );

  it("resolves recipients from user_company_memberships, not a nonexistent company_users table", () => {
    assert.match(source, /FROM dbo\.user_company_memberships cu/);
    assert.doesNotMatch(source, /dbo\.company_users/);
    assert.match(source, /cu\.role IN \(N'OWNER', N'ADMIN'\)/);
    assert.match(source, /cu\.status = N'ACTIVE'/);
  });
});
