import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { logMarketingDemoSubmitOutcome } from "./demo-lead-submit-log";

describe("logMarketingDemoSubmitOutcome", () => {
  afterEach(() => {
    mock.reset();
  });

  it("no incluye PII ni contenido del honeypot", () => {
    const info = mock.method(console, "info", () => {});

    logMarketingDemoSubmitOutcome({
      delivered: false,
      honeypotFilled: true,
      rejectionReason: "honeypot",
    });

    assert.equal(info.mock.callCount(), 1);
    const [label, payload] = info.mock.calls[0].arguments as [string, Record<string, unknown>];
    assert.equal(label, "[marketing-demo] submit outcome");
    assert.deepEqual(payload, {
      delivered: false,
      honeypotFilled: true,
      rejectionReason: "honeypot",
    });
    assert.equal(JSON.stringify(payload).includes("@"), false);
  });
});