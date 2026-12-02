import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { billingTrialReminderRepository } from "../../repositories/billing/billing-trial-reminder.repository";
import type { TrialReminderCandidate } from "../../repositories/billing/billing-trial-reminder.repository";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import {
  commercialTrialReminderRuntime,
  commercialTrialReminderService,
  escapeHtml,
  isReminderEligibleForCurrentPolicy,
} from "./commercial-trial-reminder.service";

const endsAt = new Date("2026-03-01T12:00:00.000Z");

const candidate = (overrides: Partial<TrialReminderCandidate> = {}): TrialReminderCandidate => ({
  companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  companyName: "Empresa <script>",
  termId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  trialEndsAt: endsAt,
  ownerEmail: "owner@example.com",
  ...overrides,
});

const policy = (
  modality: CompanyBillingPolicy["commercialModality"],
  trialEndsAt: string | null = endsAt.toISOString(),
): CompanyBillingPolicy => ({
  companyId: candidate().companyId,
  isExempt: modality.startsWith("EXEMPTION"),
  exemptionReason: null,
  requiresPayment: modality !== "TRIAL",
  enforceSeatLimit: true,
  allowCommercialSuspension: false,
  commercialModality: modality,
  operationalRestriction:
    modality === "TRIAL"
      ? "TRIAL_LIMITS"
      : modality === "TRIAL_EXPIRED_READ_ONLY"
        ? "TRIAL_EXPIRED_READ_ONLY"
        : "NONE",
  trialEndsAt,
  trialStartedAt: "2026-02-14T12:00:00.000Z",
});

describe("billing-trial-reminder deduplication", () => {
  it("builds stable keys per company, term, kind and trial end", () => {
    const keyA = billingTrialReminderRepository.buildDeduplicationKey({
      companyId: "C1",
      termId: "T1",
      kind: "BEFORE_EXPIRY",
      trialEndsAt: endsAt,
    });
    const keyB = billingTrialReminderRepository.buildDeduplicationKey({
      companyId: "c1",
      termId: "t1",
      kind: "BEFORE_EXPIRY",
      trialEndsAt: endsAt,
    });
    const keyC = billingTrialReminderRepository.buildDeduplicationKey({
      companyId: "c1",
      termId: "t1",
      kind: "ON_EXPIRY",
      trialEndsAt: endsAt,
    });
    assert.equal(keyA, keyB);
    assert.notEqual(keyA, keyC);
  });
});

describe("trial reminder eligibility", () => {
  it("sends before-expiry only for the current trial end", () => {
    assert.equal(isReminderEligibleForCurrentPolicy("BEFORE_EXPIRY", endsAt, policy("TRIAL")), true);
    assert.equal(
      isReminderEligibleForCurrentPolicy(
        "BEFORE_EXPIRY",
        endsAt,
        policy("TRIAL", "2026-04-01T12:00:00.000Z"),
      ),
      false,
    );
  });

  it("does not notify historical terms after conversion, exemption or extension", () => {
    for (const modality of ["STANDARD", "CUSTOM", "EXEMPTION_PERM", "EXEMPTION_TEMP", "LEGACY_UNMARKED"] as const) {
      assert.equal(isReminderEligibleForCurrentPolicy("ON_EXPIRY", endsAt, policy(modality, null)), false);
      assert.equal(isReminderEligibleForCurrentPolicy("BEFORE_EXPIRY", endsAt, policy(modality, null)), false);
    }
    assert.equal(
      isReminderEligibleForCurrentPolicy("ON_EXPIRY", endsAt, policy("TRIAL", "2026-04-15T12:00:00.000Z")),
      false,
    );
  });

  it("sends on-expiry only when the expired term is still the current restriction", () => {
    assert.equal(
      isReminderEligibleForCurrentPolicy("ON_EXPIRY", endsAt, policy("TRIAL_EXPIRED_READ_ONLY")),
      true,
    );
    assert.equal(
      isReminderEligibleForCurrentPolicy(
        "ON_EXPIRY",
        endsAt,
        policy("TRIAL_EXPIRED_READ_ONLY", "2026-01-01T00:00:00.000Z"),
      ),
      false,
    );
  });

  it("escapes company content interpolated in HTML", () => {
    assert.equal(escapeHtml(`A & B <tag> "x"`), "A &amp; B &lt;tag&gt; &quot;x&quot;");
  });
});

describe("commercial trial reminder delivery", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  const at = new Date("2026-02-27T12:00:00.000Z");

  const stubLists = (active: TrialReminderCandidate[], expired: TrialReminderCandidate[] = []) => {
    mock.method(commercialTrialReminderRuntime, "listActiveTrialReminderCandidates", async () => active);
    mock.method(commercialTrialReminderRuntime, "listRecentlyExpiredTrialCandidates", async () => expired);
    mock.method(commercialTrialReminderRuntime, "leadDays", () => 3);
  };

  it("does not consume the real send key during dry-run", async () => {
    stubLists([candidate()]);
    mock.method(commercialTrialReminderRuntime, "isDryRun", () => true);
    mock.method(commercialTrialReminderRuntime, "resolvePolicy", async () => policy("TRIAL"));
    const reserve = mock.method(commercialTrialReminderRuntime, "tryReserveDelivery", async () => {
      throw new Error("dry-run reserved a real key");
    });
    const send = mock.method(commercialTrialReminderRuntime, "sendEmail", async () => {
      throw new Error("dry-run sent mail");
    });

    const summary = await commercialTrialReminderService.processDueReminders(at);
    assert.equal(summary.beforeExpiry.dryRun, 1);
    assert.equal(summary.beforeExpiry.sent, 0);
    assert.equal(reserve.mock.calls.length, 0);
    assert.equal(send.mock.calls.length, 0);
  });

  it("reserves atomically, records sent only after SMTP acceptance, and escapes HTML", async () => {
    stubLists([candidate()]);
    mock.method(commercialTrialReminderRuntime, "isDryRun", () => false);
    mock.method(commercialTrialReminderRuntime, "resolvePolicy", async () => policy("TRIAL"));
    const reserve = mock.method(commercialTrialReminderRuntime, "tryReserveDelivery", async () => "reserved" as const);
    let html = "";
    mock.method(commercialTrialReminderRuntime, "sendEmail", async (input) => {
      html = input.html;
      return { sent: true, messageId: "msg-1", transport: "smtp" as const, publicErrorCode: null };
    });
    const markSent = mock.method(commercialTrialReminderRuntime, "markDeliverySent", async () => undefined);
    const release = mock.method(commercialTrialReminderRuntime, "releaseDeliveryReservation", async () => undefined);

    const summary = await commercialTrialReminderService.processDueReminders(at);
    assert.equal(summary.beforeExpiry.sent, 1);
    assert.equal(reserve.mock.calls.length, 1);
    assert.equal(markSent.mock.calls.length, 1);
    assert.equal(release.mock.calls.length, 0);
    assert.match(html, /Empresa &lt;script&gt;/);
    assert.doesNotMatch(html, /Empresa <script>/);
  });

  it("releases the reservation when SMTP does not accept the message", async () => {
    stubLists([candidate()]);
    mock.method(commercialTrialReminderRuntime, "isDryRun", () => false);
    mock.method(commercialTrialReminderRuntime, "resolvePolicy", async () => policy("TRIAL"));
    mock.method(commercialTrialReminderRuntime, "tryReserveDelivery", async () => "reserved" as const);
    mock.method(commercialTrialReminderRuntime, "sendEmail", async () => ({
      sent: false,
      messageId: null,
      transport: "console" as const,
      publicErrorCode: "EMAIL_CONSOLE_NOT_DELIVERED",
    }));
    const markSent = mock.method(commercialTrialReminderRuntime, "markDeliverySent", async () => undefined);
    const release = mock.method(commercialTrialReminderRuntime, "releaseDeliveryReservation", async () => undefined);

    const summary = await commercialTrialReminderService.processDueReminders(at);
    assert.equal(summary.beforeExpiry.notDelivered, 1);
    assert.equal(summary.beforeExpiry.sent, 0);
    assert.equal(markSent.mock.calls.length, 0);
    assert.equal(release.mock.calls.length, 1);
  });

  it("keeps an uncertain reservation when SMTP throws", async () => {
    stubLists([], [candidate()]);
    mock.method(commercialTrialReminderRuntime, "isDryRun", () => false);
    mock.method(commercialTrialReminderRuntime, "resolvePolicy", async () => policy("TRIAL_EXPIRED_READ_ONLY"));
    mock.method(commercialTrialReminderRuntime, "tryReserveDelivery", async () => "reserved" as const);
    mock.method(commercialTrialReminderRuntime, "sendEmail", async () => {
      throw new Error("socket hang up");
    });
    const uncertain = mock.method(commercialTrialReminderRuntime, "markDeliveryUncertain", async () => undefined);
    const release = mock.method(commercialTrialReminderRuntime, "releaseDeliveryReservation", async () => undefined);

    const summary = await commercialTrialReminderService.processDueReminders(at);
    assert.equal(summary.onExpiry.uncertain, 1);
    assert.equal(summary.onExpiry.sent, 0);
    assert.equal(uncertain.mock.calls.length, 1);
    assert.equal(release.mock.calls.length, 0);
  });

  it("skips a concurrent reservation that another worker already holds", async () => {
    stubLists([candidate()]);
    mock.method(commercialTrialReminderRuntime, "isDryRun", () => false);
    mock.method(commercialTrialReminderRuntime, "resolvePolicy", async () => policy("TRIAL"));
    mock.method(commercialTrialReminderRuntime, "tryReserveDelivery", async () => "exists" as const);
    const send = mock.method(commercialTrialReminderRuntime, "sendEmail", async () => {
      throw new Error("should not send");
    });

    const summary = await commercialTrialReminderService.processDueReminders(at);
    assert.equal(summary.beforeExpiry.skipped, 1);
    assert.equal(send.mock.calls.length, 0);
  });

  it("does not reserve a reminder for a converted company", async () => {
    stubLists([], [candidate()]);
    mock.method(commercialTrialReminderRuntime, "isDryRun", () => false);
    mock.method(commercialTrialReminderRuntime, "resolvePolicy", async () => policy("STANDARD", null));
    const reserve = mock.method(commercialTrialReminderRuntime, "tryReserveDelivery", async () => "reserved" as const);

    const summary = await commercialTrialReminderService.processDueReminders(at);
    assert.equal(summary.onExpiry.skipped, 1);
    assert.equal(reserve.mock.calls.length, 0);
  });
});
