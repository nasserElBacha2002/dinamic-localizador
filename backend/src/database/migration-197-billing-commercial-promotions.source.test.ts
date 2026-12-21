import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BILLING_COMMERCIAL_PROMOTION_MAX_PERIODS_PER_STAGE } from "../constants/billing-commercial-promotion";
import { BILLING_COMMERCIAL_PROMOTION_STATUS_TRANSITIONS } from "../constants/billing-commercial-promotion";

const backendRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const repoRoot = join(backendRoot, "..");

const read = (path: string): string => readFileSync(path, "utf8");

describe("migration 197 commercial promotions source", () => {
  const migration = read(join(repoRoot, "database/migrations/197_billing_commercial_promotions.sql"));
  const rollback = read(
    join(repoRoot, "database/migrations/rollback/197_billing_commercial_promotions_rollback.sql"),
  );
  const service = read(
    join(backendRoot, "src/services/billing/billing-commercial-promotion.service.ts"),
  );
  const repositories = [
    read(join(backendRoot, "src/repositories/billing/billing-commercial-promotion.repository.ts")),
    read(join(backendRoot, "src/repositories/billing/billing-commercial-promotion-adhesion.repository.ts")),
  ].join("\n");

  it("creates the promotion aggregate without seeding a campaign", () => {
    for (const table of [
      "billing_commercial_promotions",
      "billing_commercial_promotion_stages",
      "billing_commercial_promotion_adhesions",
      "billing_commercial_promotion_adhesion_stages",
      "billing_commercial_promotion_acceptances",
      "billing_commercial_promotion_events",
      "billing_commercial_promotion_adhesion_events",
    ]) {
      assert.match(migration, new RegExp(`dbo\\.${table}`));
      assert.match(rollback, new RegExp(`dbo\\.${table}`));
    }
    assert.match(migration, /fn_billing_promotion_adhesion_next_status/);
    assert.match(
      migration,
      /fn_billing_promotion_adhesion_first_status\(i\.company_id, i\.id\) IS NOT NULL/,
    );
    assert.match(
      migration,
      /fn_billing_promotion_adhesion_last_status\(i\.company_id, i\.id\) IS NOT NULL/,
    );
    assert.match(
      migration,
      /fn_billing_promotion_adhesion_next_status\(i\.company_id, i\.id, d\.status\) IS NOT NULL/,
    );
    assert.match(migration, /billing_commercial_promotion_acceptances acc/);
    assert.match(migration, /bp\.is_active <> 1/);
    assert.equal(migration.includes("ARGENTINA_LAUNCH_2027"), false);
    assert.equal(/INSERT\s+INTO\s+dbo\.billing_commercial_promotions/i.test(migration), false);
    assert.match(migration, new RegExp(`period_count <= ${BILLING_COMMERCIAL_PROMOTION_MAX_PERIODS_PER_STAGE}`));
    assert.doesNotMatch(migration, /period_count\s*=\s*12/);
    assert.doesNotMatch(migration, /billing_financial_obligations/);
    assert.doesNotMatch(migration, /billing_subscriptions/);
    assert.doesNotMatch(migration, /billing_subscription_terms/);
  });

  it("encodes explicit promotion transitions and blocks rollback of dinamic_attendance", () => {
    for (const [from, targets] of Object.entries(BILLING_COMMERCIAL_PROMOTION_STATUS_TRANSITIONS)) {
      for (const target of targets) {
        assert.match(migration, new RegExp(`d\\.status = N'${from}'[\\s\\S]{0,80}N'${target}'`));
      }
    }
    assert.match(rollback, /dinamic_attendance/);
    assert.match(rollback, /50197/);
    assert.match(rollback, /disposable ephemeral test database/i);
    assert.match(rollback, /197_billing_commercial_promotions\.sql/);
  });

  it("keeps the service off subscriptions, obligations, and scheduled transitions", () => {
    const combined = `${service}\n${repositories}`;
    assert.doesNotMatch(combined, /billing-subscription\.service/);
    assert.doesNotMatch(combined, /billing-financial-recurring-obligation/);
    assert.doesNotMatch(combined, /billing-financial-obligation\.service/);
    assert.doesNotMatch(combined, /billing_financial_obligations/);
    assert.doesNotMatch(combined, /billing_subscriptions/);
    assert.doesNotMatch(combined, /setInterval|node-cron|cron\.schedule/);
  });
});
