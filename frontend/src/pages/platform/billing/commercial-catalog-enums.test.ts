import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  BILLING_PERIODS,
  BILLING_PLAN_KINDS,
  BILLING_PRICE_KINDS,
} from "../../../types/billing-commercial-catalog";

function readBackendCatalogConstants(): string {
  return readFileSync(
    join(process.cwd(), "../backend/src/constants/billing-catalog.ts"),
    "utf8",
  );
}

function extractStringArray(source: string, name: string): string[] {
  const match = source.match(new RegExp(`export const ${name} = \\[([^\\]]+)\\]`));
  assert.ok(match, `missing ${name} in backend constants`);
  return match[1]
    .split(",")
    .map((token) => token.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
}

describe("commercial catalog enums vs backend", () => {
  it("matches backend billing period, plan kind and price kind constants", () => {
    const backendSource = readBackendCatalogConstants();
    assert.deepEqual(BILLING_PERIODS, extractStringArray(backendSource, "BILLING_PERIODS"));
    assert.deepEqual(BILLING_PLAN_KINDS, extractStringArray(backendSource, "BILLING_PLAN_KINDS"));
    assert.deepEqual(BILLING_PRICE_KINDS, extractStringArray(backendSource, "BILLING_PRICE_KINDS"));
    assert.ok(BILLING_PRICE_KINDS.includes("PROMOTIONAL"));
    assert.ok(!BILLING_PRICE_KINDS.includes("PROMO"));
  });
});