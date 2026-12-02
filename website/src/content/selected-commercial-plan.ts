export const SELECTED_COMMERCIAL_PLAN_STORAGE_KEY = "dinamic.selectedCommercialPlanId";

export function rememberSelectedCommercialPlan(planId: string): void {
  try {
    sessionStorage.setItem(SELECTED_COMMERCIAL_PLAN_STORAGE_KEY, planId);
  } catch {
    // Session storage can be unavailable; the visible plan id stays on the link.
  }
}

export function readSelectedCommercialPlan(): string | undefined {
  try {
    const value = sessionStorage.getItem(SELECTED_COMMERCIAL_PLAN_STORAGE_KEY)?.trim();
    if (!value || !/^[0-9a-f-]{36}$/i.test(value)) {
      return undefined;
    }
    return value;
  } catch {
    return undefined;
  }
}
