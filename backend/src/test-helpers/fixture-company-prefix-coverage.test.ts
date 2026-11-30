import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  classifyFixtureCompanyForHistoricalCleanup,
  extractFixtureCompanyPrefixesFromSource,
  isCompanyPrefixCoveredBySweep,
} from "./fixture-company-patterns";

const srcRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");

const collectIntegrationSources = (dir: string, acc: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      collectIntegrationSources(path, acc);
      continue;
    }
    if (name.endsWith(".integration.test.ts")) {
      acc.push(path);
    }
  }
  return acc;
};

describe("historical fixture company disposition (DIN-577)", () => {
  it("flags a matched company that has a non-test-domain member", () => {
    const disposition = classifyFixtureCompanyForHistoricalCleanup("Billing Policy Co abc", {
      memberEmails: ["owner@cliente-real.com"],
      invitationEmails: ["billing-policy-abc@test.local"],
    });
    assert.equal(disposition.suspicious, true);
    assert.equal(disposition.delete, false);
  });

  it("deletes a high-confidence fixture whose audience is only test domains", () => {
    const disposition = classifyFixtureCompanyForHistoricalCleanup("Integration Test Co 1", {
      memberEmails: [],
      invitationEmails: ["owner@integration.test"],
    });
    assert.equal(disposition.delete, true);
    assert.equal(disposition.suspicious, false);
  });

  it("deletes a Phase1Tenant company with the generated name and no audience", () => {
    const disposition = classifyFixtureCompanyForHistoricalCleanup("Phase1Tenant 1710000000000-ab12cd", {
      memberEmails: [],
      invitationEmails: [],
    });
    assert.equal(disposition.delete, true);
    assert.equal(disposition.suspicious, false);
  });

  it("keeps an empty company suspicious when the name is only the prefix", () => {
    const disposition = classifyFixtureCompanyForHistoricalCleanup("Phase1Tenant Acme", {
      memberEmails: [],
      invitationEmails: [],
    });
    assert.equal(disposition.delete, false);
    assert.equal(disposition.suspicious, true);
  });

  it("treats phase2.reviewer.<uuid>@example.com as a fixture audience", () => {
    const disposition = classifyFixtureCompanyForHistoricalCleanup("Phase2Audit 1710000000000-ab12cd", {
      memberEmails: ["phase2.reviewer.550e8400-e29b-41d4-a716-446655440000@example.com"],
      invitationEmails: [],
    });
    assert.equal(disposition.delete, true);
    assert.equal(disposition.suspicious, false);
  });

  it("does not treat other example.com addresses as fixture emails", () => {
    const disposition = classifyFixtureCompanyForHistoricalCleanup("Phase2Audit 1710000000000-ab12cd", {
      memberEmails: ["phase2.reviewer.not-a-uuid@example.com"],
      invitationEmails: [],
    });
    assert.equal(disposition.delete, false);
    assert.equal(disposition.suspicious, true);
  });

  it("keeps a Phase2Audit company suspicious when a member uses a real domain", () => {
    const disposition = classifyFixtureCompanyForHistoricalCleanup("Phase2Audit 1710000000000-ab12cd", {
      memberEmails: [
        "phase2.reviewer.550e8400-e29b-41d4-a716-446655440000@example.com",
        "owner@gmail.com",
      ],
      invitationEmails: [],
    });
    assert.equal(disposition.delete, false);
    assert.equal(disposition.suspicious, true);
    assert.match(disposition.reason, /owner@gmail.com/);
  });
});

describe("integration fixture company prefixes (DIN-577)", () => {
  it("only creates companies whose names are covered by the sweep", () => {
    const missing = new Map<string, string[]>();
    for (const path of collectIntegrationSources(srcRoot)) {
      const source = readFileSync(path, "utf8");
      for (const prefix of extractFixtureCompanyPrefixesFromSource(source)) {
        if (!isCompanyPrefixCoveredBySweep(prefix)) {
          const rel = path.slice(srcRoot.length + 1);
          const files = missing.get(prefix) ?? [];
          files.push(rel);
          missing.set(prefix, files);
        }
      }
    }
    assert.deepEqual(
      [...missing.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      [],
      "Add the new company prefix to FIXTURE_COMPANY_NAME_PREFIXES so the sweep and historical cleanup can see it.",
    );
  });
});
