import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dedupeFinancialNotificationRecipients } from "./billing-financial-notification-recipients";

describe("billing financial notification recipients", () => {
  it("dedupes owner and admin emails case-insensitively", () => {
    const recipients = dedupeFinancialNotificationRecipients([
      { email: "Admin@corp.com", role: "ADMIN" },
      { email: "admin@corp.com", role: "OWNER" },
      { email: "ops@corp.com", role: "ADMIN" },
    ]);
    assert.equal(recipients.length, 2);
    assert.deepEqual(
      recipients.map((row) => row.email.toLowerCase()).sort(),
      ["admin@corp.com", "ops@corp.com"],
    );
  });
});