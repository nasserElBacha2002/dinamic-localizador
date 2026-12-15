import { env } from "../../config/env";

export const isBillingFinancialSuspensionEnforcementEnabled = (): boolean => {
  const raw = process.env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  return env.BILLING_FINANCIAL_SUSPENSION_ENFORCEMENT_ENABLED;
};

export const isBillingFinancialSuspensionDryRun = (): boolean =>
  env.BILLING_FINANCIAL_SUSPENSION_DRY_RUN;

/** Writes (suspension rows, notifications, cursor) only when enforcement is on and dry-run is off. */
export const shouldPersistFinancialSuspensionChanges = (): boolean =>
  isBillingFinancialSuspensionEnforcementEnabled() && !isBillingFinancialSuspensionDryRun();

/** Operational overlay, workspace banners, and effective restriction when enforcement is enabled. */
export const shouldExposeEffectiveFinancialSuspension = (): boolean =>
  isBillingFinancialSuspensionEnforcementEnabled();