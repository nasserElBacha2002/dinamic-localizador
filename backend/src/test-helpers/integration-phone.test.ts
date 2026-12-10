import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { uniqueIntegrationPhone } from "./integration-phone";

describe("uniqueIntegrationPhone", () => {
  it("returns distinct E.164 numeric values on rapid calls", () => {
    const phones = new Set<string>();
    for (let index = 0; index < 20; index += 1) {
      const phone = uniqueIntegrationPhone();
      assert.match(phone, /^\+54911\d{8}$/);
      phones.add(phone);
    }
    assert.equal(phones.size, 20);
  });
});