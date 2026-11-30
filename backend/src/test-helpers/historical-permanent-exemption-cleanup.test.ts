import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PROTECTED_STRATEGIC_COMPANY_EXEMPTIONS } from "../constants/billing-company-exemption";
import {
  decidePermanentExemptionCleanup,
  deleteDeletableFixturePermanentExemptions,
  summarizePermanentOpenExemptions,
} from "./historical-permanent-exemption-cleanup";

const FIXTURE_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

describe("permanent exemption cleanup (DIN-577)", () => {
  it("skips fixture companies with permanent exemptions unless the flag is set", () => {
    assert.equal(
      decidePermanentExemptionCleanup({
        companyId: FIXTURE_ID,
        deletableFixture: true,
        hasPermanentOpenExemption: true,
        includePermanentExemptionFixtures: false,
      }),
      "skip-permanent-exemption",
    );
    assert.equal(
      decidePermanentExemptionCleanup({
        companyId: FIXTURE_ID,
        deletableFixture: true,
        hasPermanentOpenExemption: false,
        includePermanentExemptionFixtures: false,
      }),
      "cascade",
    );
  });

  it("applies the flag only to deletable fixture companies", () => {
    assert.equal(
      decidePermanentExemptionCleanup({
        companyId: FIXTURE_ID,
        deletableFixture: true,
        hasPermanentOpenExemption: true,
        includePermanentExemptionFixtures: true,
      }),
      "delete-exemptions-then-cascade",
    );
    assert.equal(
      decidePermanentExemptionCleanup({
        companyId: OTHER_ID,
        deletableFixture: false,
        hasPermanentOpenExemption: true,
        includePermanentExemptionFixtures: true,
      }),
      "refuse-not-fixture",
    );
  });

  it("never selects a protected strategic company for exemption deletion", () => {
    const protectedId = PROTECTED_STRATEGIC_COMPANY_EXEMPTIONS[0].companyId;
    assert.equal(
      decidePermanentExemptionCleanup({
        companyId: protectedId,
        deletableFixture: true,
        hasPermanentOpenExemption: true,
        includePermanentExemptionFixtures: true,
      }),
      "refuse-protected",
    );
  });

  it("does not disable the trigger or delete exemptions for a protected company", async () => {
    const calls: string[] = [];
    const steps = {
      disableTrigger: async () => {
        calls.push("disable");
      },
      deleteExemptions: async () => {
        calls.push("delete");
      },
      enableTrigger: async () => {
        calls.push("enable");
      },
      cascade: async () => {
        calls.push("cascade");
      },
      repairTrigger: async () => {
        calls.push("repair");
      },
    };
    await assert.rejects(
      () =>
        deleteDeletableFixturePermanentExemptions(
          PROTECTED_STRATEGIC_COMPANY_EXEMPTIONS[1].companyId,
          steps,
        ),
      /protected strategic company/i,
    );
    assert.deepEqual(calls, []);
  });

  it("re-enables the trigger when the cascade fails", async () => {
    const calls: string[] = [];
    await assert.rejects(
      () =>
        deleteDeletableFixturePermanentExemptions(FIXTURE_ID, {
          disableTrigger: async () => {
            calls.push("disable");
          },
          deleteExemptions: async (companyId) => {
            calls.push(`delete:${companyId}`);
          },
          enableTrigger: async () => {
            calls.push("enable");
          },
          cascade: async () => {
            calls.push("cascade");
            throw new Error("cascade failed");
          },
          repairTrigger: async () => {
            calls.push("repair");
          },
        }),
      /cascade failed/,
    );
    assert.deepEqual(calls, ["disable", `delete:${FIXTURE_ID}`, "enable", "cascade", "repair"]);
  });

  it("splits the permanent-exemption count between deletable fixtures and others", () => {
    const summary = summarizePermanentOpenExemptions([
      { id: FIXTURE_ID, permanentOpenExemptions: 1, deletableFixture: true },
      { id: OTHER_ID, permanentOpenExemptions: 2, deletableFixture: false },
      {
        id: PROTECTED_STRATEGIC_COMPANY_EXEMPTIONS[2].companyId,
        permanentOpenExemptions: 1,
        deletableFixture: true,
      },
      { id: "33333333-3333-4333-8333-333333333333", permanentOpenExemptions: 0, deletableFixture: true },
    ]);
    assert.equal(summary.total, 3);
    assert.equal(summary.deletableFixtures, 1);
    assert.equal(summary.others, 2);
  });
});
