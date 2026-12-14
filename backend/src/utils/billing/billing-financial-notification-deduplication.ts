import { createHash } from "node:crypto";
import type { BillingFinancialNotificationKind } from "../../constants/billing-financial-notification";

const normalizeId = (value: string): string => value.trim().toLowerCase();

/** Fixed-length SHA-256 hex (64 chars); identity excludes scheduled_at. */
export const buildFinancialNotificationDeduplicationKey = (input: {
  kind: BillingFinancialNotificationKind;
  companyId: string;
  recipientEmail: string;
  billingFinancialObligationId?: string | null;
  billingFinancialTransferMovementId?: string | null;
}): string => {
  const payload = [
    input.kind,
    normalizeId(input.companyId),
    input.billingFinancialObligationId
      ? normalizeId(input.billingFinancialObligationId)
      : "-",
    input.billingFinancialTransferMovementId
      ? normalizeId(input.billingFinancialTransferMovementId)
      : "-",
    input.recipientEmail.trim().toLowerCase(),
  ].join("|");
  return createHash("sha256").update(payload, "utf8").digest("hex");
};