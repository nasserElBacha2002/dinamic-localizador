import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyFinancialNotificationSmtpResult } from "./billing-financial-notification-smtp-outcome";

describe("billing financial notification smtp outcome", () => {
  it("classifies accepted smtp deliveries", () => {
    const outcome = classifyFinancialNotificationSmtpResult({
      sent: true,
      transport: "smtp",
      messageId: "mid",
    });
    assert.equal(outcome.kind, "accepted");
  });

  it("classifies disabled transport as definitive", () => {
    const outcome = classifyFinancialNotificationSmtpResult({
      sent: false,
      transport: "console",
      messageId: null,
    });
    assert.equal(outcome.kind, "rejected_definitive");
  });

  it("classifies other rejections as transient", () => {
    const outcome = classifyFinancialNotificationSmtpResult({
      sent: false,
      transport: "smtp",
      messageId: null,
    });
    assert.equal(outcome.kind, "rejected_transient");
  });
});