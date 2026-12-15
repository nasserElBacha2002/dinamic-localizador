export type FinancialNotificationRecipient = {
  email: string;
  role: "OWNER" | "ADMIN";
};

export const dedupeFinancialNotificationRecipients = (
  recipients: FinancialNotificationRecipient[],
): FinancialNotificationRecipient[] => {
  const seen = new Set<string>();
  const result: FinancialNotificationRecipient[] = [];
  for (const recipient of recipients) {
    const normalized = recipient.email.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push({ email: recipient.email.trim(), role: recipient.role });
  }
  return result;
};