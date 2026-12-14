import { createHash } from "node:crypto";
import type { BillingFinancialNotificationKind } from "../../constants/billing-financial-notification";

const normalizeId = (value: string): string => value.trim().toLowerCase();

const SUSPENSION_EPISODE_KINDS = new Set<BillingFinancialNotificationKind>([
  "SUSPENSION_APPLIED",
  "SUSPENSION_RESOLVED",
]);

/** Fixed-length SHA-256 hex (64 chars); identity excludes scheduled_at. */
export const buildFinancialNotificationDeduplicationKey = (input: {
  kind: BillingFinancialNotificationKind;
  companyId: string;
  recipientEmail: string;
  billingFinancialObligationId?: string | null;
  billingFinancialTransferMovementId?: string | null;
  billingFinancialSuspensionId?: string | null;
}): string => {
  const segments = [
    input.kind,
    normalizeId(input.companyId),
    input.billingFinancialObligationId
      ? normalizeId(input.billingFinancialObligationId)
      : "-",
    input.billingFinancialTransferMovementId
      ? normalizeId(input.billingFinancialTransferMovementId)
      : "-",
  ];

  if (SUSPENSION_EPISODE_KINDS.has(input.kind)) {
    segments.push(
      input.billingFinancialSuspensionId
        ? normalizeId(input.billingFinancialSuspensionId)
        : "-",
    );
  }

  segments.push(input.recipientEmail.trim().toLowerCase());

  const payload = segments.join("|");
  return createHash("sha256").update(payload, "utf8").digest("hex");
};