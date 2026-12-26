import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decryptPhoneForObservability,
  encryptPhoneForObservability,
} from "./whatsapp-observability-phone-crypto";

describe("whatsapp observability phone crypto", () => {
  const secret = "test-secret-at-least-16";
  const phone = "+5491112345678";

  it("round-trips encrypted phones", () => {
    const encrypted = encryptPhoneForObservability(phone, secret);
    assert.ok(encrypted.startsWith("v1:"));
    assert.equal(decryptPhoneForObservability(encrypted, secret), phone);
  });

  it("rejects truncated and oversized authentication tags", () => {
    const [version, iv, encodedTag, data] = encryptPhoneForObservability(phone, secret).split(":");
    const tag = Buffer.from(encodedTag, "base64url");
    const truncated = tag.subarray(0, 12);
    const oversized = Buffer.concat([tag, Buffer.from([0])]);

    for (const invalidTag of [truncated, oversized]) {
      const payload = [version, iv, invalidTag.toString("base64url"), data].join(":");
      assert.equal(decryptPhoneForObservability(payload, secret), null);
    }
  });

  it("rejects an IV shorter than 12 bytes", () => {
    const [version, encodedIv, tag, data] = encryptPhoneForObservability(phone, secret).split(":");
    const shortIv = Buffer.from(encodedIv, "base64url").subarray(0, 11).toString("base64url");
    assert.equal(decryptPhoneForObservability([version, shortIv, tag, data].join(":"), secret), null);
  });

  it("rejects extra or missing parts and noncanonical base64url", () => {
    const encrypted = encryptPhoneForObservability(phone, secret);
    assert.equal(decryptPhoneForObservability(`${encrypted}:extra`, secret), null);
    assert.equal(decryptPhoneForObservability(encrypted.split(":").slice(0, 3).join(":"), secret), null);
    assert.equal(decryptPhoneForObservability(`${encrypted}!`, secret), null);
  });

  it("supports legacy plaintext values", () => {
    assert.equal(
      decryptPhoneForObservability("+5491112345678", "test-secret-at-least-16"),
      "+5491112345678",
    );
  });
});
