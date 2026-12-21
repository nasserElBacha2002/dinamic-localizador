/** True only when promotion persistence is missing (migrations not applied), not for generic failures. */
export const isPromotionPortalStorageUnavailable = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  if (/Invalid object name '(dbo\.)?billing_commercial_promotion/i.test(message)) {
    return true;
  }
  if (/50199/.test(message) && /billing_commercial_promotion|promotion adhesions/i.test(message)) {
    return true;
  }
  return false;
};