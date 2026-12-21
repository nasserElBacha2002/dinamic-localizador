import type { BillingPeriod } from "../../constants/billing-catalog";
import type { BillingSubscription } from "../../types/billing-subscription";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import { billingFinancialBankTransferConfig } from "../../config/billing-financial-bank-transfer";
import { effectivePeriodEndMs } from "./effective-period";
import {
  addUtcBillingPeriodEnd,
  addUtcCalendarDays,
  parseContractInstant,
  resolveContractAnniversaryAnchorDay,
  startOfUtcDay,
} from "./billing-financial-obligation-period";
import { isTermFinanciallyBillable } from "./billing-financial-obligation-snapshot";
import { doesTermFullyCoverContractPeriod } from "./billing-financial-term-period-coverage";

export type RecurringObligationPeriodCandidate = {
  contractPeriodStart: Date;
  contractPeriodEnd: Date;
  dueAt: Date;
  billingSubscriptionTermId: string;
  billingPeriod: BillingPeriod;
  contractAnniversaryAnchorDay: number;
};

const resolveFirstBillablePaidTerm = (
  terms: BillingSubscriptionTerm[],
): BillingSubscriptionTerm | null => {
  const billable = terms
    .filter((term) => isTermFinanciallyBillable(term))
    .sort(
      (left, right) =>
        parseContractInstant(left.effectiveFrom).getTime() -
        parseContractInstant(right.effectiveFrom).getTime(),
    );
  return billable[0] ?? null;
};

export const resolveContractAnniversaryInstant = (
  terms: BillingSubscriptionTerm[],
  subscription: BillingSubscription,
): Date | null => {
  const firstBillable = resolveFirstBillablePaidTerm(terms);
  if (firstBillable) {
    return parseContractInstant(firstBillable.effectiveFrom);
  }
  return parseContractInstant(subscription.effectiveFrom);
};

export const buildRecurringDueAt = (periodStart: Date): Date =>
  addUtcCalendarDays(
    periodStart,
    billingFinancialBankTransferConfig.getInitialObligationDueCalendarDays(),
  );

const findAnniversaryPeriodStartAtOrBefore = (input: {
  anniversaryAnchor: Date;
  billingPeriod: BillingPeriod;
  referenceNow: Date;
}): Date => {
  const anchorDay = resolveContractAnniversaryAnchorDay(input.anniversaryAnchor);
  let periodStart = parseContractInstant(input.anniversaryAnchor);
  const referenceMs = input.referenceNow.getTime();
  for (let i = 0; i < 600; i += 1) {
    const periodEnd = addUtcBillingPeriodEnd(input.billingPeriod, periodStart, anchorDay);
    if (periodEnd.getTime() > referenceMs) {
      return periodStart;
    }
    periodStart = periodEnd;
  }
  return periodStart;
};

export const resolveRecurringGenerationEarliestStart = (input: {
  recoveryAuthorizedFrom?: Date;
}): Date => {
  if (input.recoveryAuthorizedFrom) {
    return startOfUtcDay(input.recoveryAuthorizedFrom);
  }
  return new Date(0);
};

export const computeNextRecurringPeriodCandidates = (input: {
  subscription: BillingSubscription;
  terms: BillingSubscriptionTerm[];
  latestObligationPeriodEnd: Date | null;
  hasAnyObligation: boolean;
  resolveTermAt: (at: Date) => BillingSubscriptionTerm | null;
  referenceNow: Date;
  recoveryAuthorizedFrom?: Date;
  maxCandidates?: number;
}): RecurringObligationPeriodCandidate[] => {
  const maxCandidates = input.maxCandidates ?? 3;
  const anniversaryAnchor = resolveContractAnniversaryInstant(input.terms, input.subscription);
  if (!anniversaryAnchor) {
    return [];
  }
  const anchorDay = resolveContractAnniversaryAnchorDay(anniversaryAnchor);
  const recoveryCutoff = input.recoveryAuthorizedFrom
    ? resolveRecurringGenerationEarliestStart({
        recoveryAuthorizedFrom: input.recoveryAuthorizedFrom,
      })
    : null;
  const todayStart = startOfUtcDay(input.referenceNow);
  const generationFloor = recoveryCutoff ?? todayStart;
  const generationFloorMs = generationFloor.getTime();

  const defaultBillingPeriod =
    resolveFirstBillablePaidTerm(input.terms)?.billingPeriod ?? "MONTHLY";

  if (
    input.latestObligationPeriodEnd &&
    parseContractInstant(input.latestObligationPeriodEnd).getTime() >
      input.referenceNow.getTime()
  ) {
    return [];
  }

  let periodStart: Date | null = input.latestObligationPeriodEnd
    ? parseContractInstant(input.latestObligationPeriodEnd)
    : parseContractInstant(anniversaryAnchor);

  if (input.hasAnyObligation && periodStart.getTime() < generationFloorMs) {
    if (recoveryCutoff) {
      for (let align = 0; align < 600 && periodStart.getTime() < generationFloorMs; align += 1) {
        const advancePeriod =
          input.resolveTermAt(periodStart)?.billingPeriod ?? defaultBillingPeriod;
        periodStart = addUtcBillingPeriodEnd(advancePeriod, periodStart, anchorDay);
      }
    } else {
      periodStart = findAnniversaryPeriodStartAtOrBefore({
        anniversaryAnchor,
        billingPeriod: defaultBillingPeriod,
        referenceNow: input.referenceNow,
      });
    }
  }

  if (!input.hasAnyObligation && periodStart.getTime() > input.referenceNow.getTime()) {
    periodStart = findAnniversaryPeriodStartAtOrBefore({
      anniversaryAnchor,
      billingPeriod: defaultBillingPeriod,
      referenceNow: input.referenceNow,
    });
  }

  if (
    !input.hasAnyObligation &&
    recoveryCutoff &&
    periodStart.getTime() < generationFloorMs
  ) {
    periodStart = findAnniversaryPeriodStartAtOrBefore({
      anniversaryAnchor,
      billingPeriod: defaultBillingPeriod,
      referenceNow: generationFloor,
    });
    for (let align = 0; align < 600 && periodStart.getTime() < generationFloorMs; align += 1) {
      const advancePeriod =
        input.resolveTermAt(periodStart)?.billingPeriod ?? defaultBillingPeriod;
      periodStart = addUtcBillingPeriodEnd(advancePeriod, periodStart, anchorDay);
    }
  }

  const subscriptionEndMs = effectivePeriodEndMs(
    input.subscription.effectiveTo ? parseContractInstant(input.subscription.effectiveTo) : null,
  );
  const candidates: RecurringObligationPeriodCandidate[] = [];

  for (let i = 0; i < 48 && candidates.length < maxCandidates; i += 1) {
    if (!periodStart || periodStart.getTime() > input.referenceNow.getTime()) {
      break;
    }
    const skipPeriodsBeforeGenerationFloor =
      input.hasAnyObligation || recoveryCutoff != null;
    if (skipPeriodsBeforeGenerationFloor && periodStart.getTime() < generationFloorMs) {
      const skipPeriod = input.resolveTermAt(periodStart)?.billingPeriod ?? defaultBillingPeriod;
      const previewEnd = addUtcBillingPeriodEnd(skipPeriod, periodStart, anchorDay);
      if (previewEnd.getTime() <= todayStart.getTime()) {
        periodStart = previewEnd;
        continue;
      }
      if (recoveryCutoff && previewEnd.getTime() <= generationFloorMs) {
        periodStart = previewEnd;
        continue;
      }
    }

    const term = input.resolveTermAt(periodStart);
    if (!term) {
      const skipPeriod = defaultBillingPeriod;
      periodStart = addUtcBillingPeriodEnd(skipPeriod, periodStart, anchorDay);
      continue;
    }
    if (term.cancelledAt != null) {
      break;
    }
    if (!isTermFinanciallyBillable(term)) {
      periodStart = addUtcBillingPeriodEnd(term.billingPeriod, periodStart, anchorDay);
      continue;
    }

    const periodEnd = addUtcBillingPeriodEnd(term.billingPeriod, periodStart, anchorDay);
    if (periodEnd.getTime() > subscriptionEndMs) {
      break;
    }
    if (!doesTermFullyCoverContractPeriod(term, periodStart, periodEnd)) {
      periodStart = addUtcBillingPeriodEnd(term.billingPeriod, periodStart, anchorDay);
      continue;
    }

    candidates.push({
      contractPeriodStart: new Date(periodStart.getTime()),
      contractPeriodEnd: periodEnd,
      dueAt: buildRecurringDueAt(periodStart),
      billingSubscriptionTermId: term.id,
      billingPeriod: term.billingPeriod,
      contractAnniversaryAnchorDay: anchorDay,
    });

    periodStart = periodEnd;
  }

  return candidates;
};