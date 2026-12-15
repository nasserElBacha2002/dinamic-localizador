import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import { effectivePeriodEndMs } from "./effective-period";
import { parseContractInstant } from "./billing-financial-obligation-period";

/** Half-open term [effectiveFrom, effectiveTo) must fully contain [periodStart, periodEnd). */
export const doesTermFullyCoverContractPeriod = (
  term: BillingSubscriptionTerm,
  periodStart: Date,
  periodEnd: Date,
): boolean => {
  const termFromMs = parseContractInstant(term.effectiveFrom).getTime();
  const termToMs = effectivePeriodEndMs(
    term.effectiveTo ? parseContractInstant(term.effectiveTo) : null,
  );
  return (
    periodStart.getTime() >= termFromMs &&
    periodEnd.getTime() <= termToMs &&
    periodEnd.getTime() > periodStart.getTime()
  );
};