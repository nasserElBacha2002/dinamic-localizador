import { env } from "../../config/env";
import {
  billingTrialReminderRepository,
  type TrialReminderCandidate,
  type TrialReminderKind,
} from "../../repositories/billing/billing-trial-reminder.repository";
import type { CompanyBillingPolicy } from "../../types/billing-company-exemption";
import { classifyMarketingSmtpResult } from "../marketing/demo-lead-smtp-outcome";
import { sendEmail } from "../email.service";
import { billingCommercialModalityService } from "./billing-commercial-modality.service";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type ReminderOutcomeCounts = {
  sent: number;
  skipped: number;
  dryRun: number;
  notDelivered: number;
  uncertain: number;
};

const emptyCounts = (): ReminderOutcomeCounts => ({
  sent: 0,
  skipped: 0,
  dryRun: 0,
  notDelivered: 0,
  uncertain: 0,
});

export const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const plainText = (value: string): string => value.replace(/[\r\n]+/g, " ").trim();

const sameInstant = (iso: string | null, date: Date): boolean => {
  if (!iso) {
    return false;
  }
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) {
    return false;
  }
  return Math.abs(ms - date.getTime()) < 1000;
};

/**
 * Current modality wins over historical trial terms.
 * Converted, exempt, legacy, and extended trials do not receive notices for an old end date.
 */
export const isReminderEligibleForCurrentPolicy = (
  kind: TrialReminderKind,
  candidateEndsAt: Date,
  policy: Pick<CompanyBillingPolicy, "commercialModality" | "trialEndsAt">,
): boolean => {
  if (kind === "BEFORE_EXPIRY") {
    return policy.commercialModality === "TRIAL" && sameInstant(policy.trialEndsAt, candidateEndsAt);
  }
  return (
    policy.commercialModality === "TRIAL_EXPIRED_READ_ONLY" &&
    sameInstant(policy.trialEndsAt, candidateEndsAt)
  );
};

const buildBeforeExpirySubject = (companyName: string, daysLeft: number): string =>
  `Tu prueba de Dinamic Operations vence en ${daysLeft} día${daysLeft === 1 ? "" : "s"} (${plainText(companyName)})`;

const buildOnExpirySubject = (companyName: string): string =>
  `Finalizó tu prueba gratuita de Dinamic Operations (${plainText(companyName)})`;

const buildBeforeExpiryBody = (input: { companyName: string; daysLeft: number; endsAt: Date }): {
  text: string;
  html: string;
} => {
  const endsLabel = input.endsAt.toLocaleString("es-AR", { dateStyle: "long", timeStyle: "short" });
  const companyName = plainText(input.companyName);
  const text = `Hola,\n\nTu prueba gratuita de Dinamic Operations para ${companyName} vence en ${input.daysLeft} día${input.daysLeft === 1 ? "" : "s"} (${endsLabel}).\n\nPodés solicitar la contratación desde la aplicación, con tu empresa actual, sin crear otra cuenta.\n\n— Dinamic Operations`;
  const html = `<p>Hola,</p><p>Tu prueba gratuita de <strong>Dinamic Operations</strong> para <strong>${escapeHtml(companyName)}</strong> vence en <strong>${input.daysLeft}</strong> día${input.daysLeft === 1 ? "" : "s"} (${escapeHtml(endsLabel)}).</p><p>Podés solicitar la contratación desde la aplicación, con tu empresa actual, sin crear otra cuenta.</p><p>— Dinamic Operations</p>`;
  return { text, html };
};

const buildOnExpiryBody = (companyName: string): { text: string; html: string } => {
  const safeName = plainText(companyName);
  const text = `Hola,\n\nLa prueba gratuita de Dinamic Operations para ${safeName} finalizó. La operación queda en modo solo lectura hasta contratar un plan.\n\nPodés solicitar la contratación desde la aplicación, con tu empresa actual.\n\n— Dinamic Operations`;
  const html = `<p>Hola,</p><p>La prueba gratuita de <strong>Dinamic Operations</strong> para <strong>${escapeHtml(safeName)}</strong> finalizó. La operación queda en modo solo lectura hasta contratar un plan.</p><p>Podés solicitar la contratación desde la aplicación, con tu empresa actual.</p><p>— Dinamic Operations</p>`;
  return { text, html };
};

const shouldSendBeforeExpiry = (candidate: TrialReminderCandidate, at: Date, leadDays: number): boolean => {
  const msUntilEnd = candidate.trialEndsAt.getTime() - at.getTime();
  if (msUntilEnd <= 0) {
    return false;
  }
  return msUntilEnd / MS_PER_DAY <= leadDays;
};

/** Test seam. Production uses the repository, modality service, and SMTP classifier. */
export const commercialTrialReminderRuntime = {
  listActiveTrialReminderCandidates: (at: Date) =>
    billingTrialReminderRepository.listActiveTrialReminderCandidates(at),
  listRecentlyExpiredTrialCandidates: (at: Date, lookbackHours: number) =>
    billingTrialReminderRepository.listRecentlyExpiredTrialCandidates(at, lookbackHours),
  resolvePolicy: (companyId: string, at: Date) =>
    billingCommercialModalityService.resolveCompanyBillingPolicy(companyId, at),
  tryReserveDelivery: billingTrialReminderRepository.tryReserveDelivery.bind(billingTrialReminderRepository),
  markDeliverySent: billingTrialReminderRepository.markDeliverySent.bind(billingTrialReminderRepository),
  markDeliveryUncertain: billingTrialReminderRepository.markDeliveryUncertain.bind(
    billingTrialReminderRepository,
  ),
  releaseDeliveryReservation: billingTrialReminderRepository.releaseDeliveryReservation.bind(
    billingTrialReminderRepository,
  ),
  sendEmail,
  isDryRun: () => env.BILLING_TRIAL_REMINDER_DRY_RUN,
  leadDays: () => env.BILLING_TRIAL_REMINDER_LEAD_DAYS,
};

const tally = (counts: ReminderOutcomeCounts, outcome: keyof ReminderOutcomeCounts): void => {
  counts[outcome] += 1;
};

const deliverReminder = async (input: {
  candidate: TrialReminderCandidate;
  kind: TrialReminderKind;
  subject: string;
  text: string;
  html: string;
  at: Date;
}): Promise<keyof ReminderOutcomeCounts> => {
  const policy = await commercialTrialReminderRuntime.resolvePolicy(input.candidate.companyId, input.at);
  if (!isReminderEligibleForCurrentPolicy(input.kind, input.candidate.trialEndsAt, policy)) {
    return "skipped";
  }

  if (commercialTrialReminderRuntime.isDryRun()) {
    return "dryRun";
  }

  const deduplicationKey = billingTrialReminderRepository.buildDeduplicationKey({
    companyId: input.candidate.companyId,
    termId: input.candidate.termId,
    kind: input.kind,
    trialEndsAt: input.candidate.trialEndsAt,
  });
  const reservation = await commercialTrialReminderRuntime.tryReserveDelivery({
    companyId: input.candidate.companyId,
    termId: input.candidate.termId,
    kind: input.kind,
    trialEndsAt: input.candidate.trialEndsAt,
    recipientEmail: input.candidate.ownerEmail,
    deduplicationKey,
  });
  if (reservation === "exists") {
    return "skipped";
  }

  try {
    const emailResult = await commercialTrialReminderRuntime.sendEmail({
      to: input.candidate.ownerEmail,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
    const outcome = classifyMarketingSmtpResult(emailResult);
    if (outcome.kind === "accepted") {
      await commercialTrialReminderRuntime.markDeliverySent({
        deduplicationKey,
        emailTransport: outcome.result.transport,
        emailMessageId: outcome.result.messageId,
      });
      return "sent";
    }
    await commercialTrialReminderRuntime.releaseDeliveryReservation(deduplicationKey);
    return "notDelivered";
  } catch (error) {
    console.error("[commercial-trial-reminder] smtp outcome uncertain", {
      kind: input.kind,
      companyId: input.candidate.companyId,
      message: error instanceof Error ? error.name : "unknown",
    });
    await commercialTrialReminderRuntime.markDeliveryUncertain({
      deduplicationKey,
      emailTransport: null,
    });
    return "uncertain";
  }
};

const bump = async (
  counts: ReminderOutcomeCounts,
  input: Parameters<typeof deliverReminder>[0],
): Promise<void> => {
  tally(counts, await deliverReminder(input));
};

export const commercialTrialReminderService = {
  async processDueReminders(at: Date = new Date()): Promise<{
    beforeExpiry: ReminderOutcomeCounts;
    onExpiry: ReminderOutcomeCounts;
  }> {
    const leadDays = commercialTrialReminderRuntime.leadDays();
    const summary = {
      beforeExpiry: emptyCounts(),
      onExpiry: emptyCounts(),
    };

    const activeTrials = await commercialTrialReminderRuntime.listActiveTrialReminderCandidates(at);
    for (const candidate of activeTrials) {
      if (!shouldSendBeforeExpiry(candidate, at, leadDays)) {
        continue;
      }
      const daysLeft = Math.max(1, Math.ceil((candidate.trialEndsAt.getTime() - at.getTime()) / MS_PER_DAY));
      const { text, html } = buildBeforeExpiryBody({
        companyName: candidate.companyName,
        daysLeft,
        endsAt: candidate.trialEndsAt,
      });
      await bump(summary.beforeExpiry, {
        candidate,
        kind: "BEFORE_EXPIRY",
        subject: buildBeforeExpirySubject(candidate.companyName, daysLeft),
        text,
        html,
        at,
      });
    }

    const lookbackHours = Math.max(48, leadDays * 24 + 24);
    const expiredTrials = await commercialTrialReminderRuntime.listRecentlyExpiredTrialCandidates(
      at,
      lookbackHours,
    );
    for (const candidate of expiredTrials) {
      const { text, html } = buildOnExpiryBody(candidate.companyName);
      await bump(summary.onExpiry, {
        candidate,
        kind: "ON_EXPIRY",
        subject: buildOnExpirySubject(candidate.companyName),
        text,
        html,
        at,
      });
    }

    return summary;
  },
};
