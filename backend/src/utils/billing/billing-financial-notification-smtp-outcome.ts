import type { EmailSendResult } from "../../services/email.service";

export type FinancialNotificationSmtpOutcome =
  | { kind: "accepted"; result: EmailSendResult }
  | { kind: "rejected_definitive"; result: EmailSendResult }
  | { kind: "rejected_transient"; result: EmailSendResult }
  | { kind: "uncertain" };

/** Definitive: transport disabled or not configured — retries will not help. */
export const classifyFinancialNotificationSmtpResult = (
  result: EmailSendResult,
): FinancialNotificationSmtpOutcome => {
  if (result.sent === true && result.transport === "smtp") {
    return { kind: "accepted", result };
  }
  if (
    result.transport === "disabled" ||
    result.transport === "console" ||
    result.publicErrorCode === "EMAIL_TRANSPORT_DISABLED" ||
    result.publicErrorCode === "EMAIL_CONSOLE_NOT_DELIVERED"
  ) {
    return { kind: "rejected_definitive", result };
  }
  return { kind: "rejected_transient", result };
};