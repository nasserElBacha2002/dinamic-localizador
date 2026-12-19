/**
 * DIN-642 Fase 3 — calendar-driven adhesion lifecycle (no side effects).
 *
 * Reconciliation catches up commercial status to the immutable adhesion calendar.
 * It never rolls commercial status backward and never emits financial debt.
 */
import {
  stageKindToCommercialStatus,
  type BillingCommercialPromotionAdhesionStatus,
  type BillingCommercialPromotionCommercialStatus,
} from "../../constants/billing-commercial-promotion";
import type {
  BillingCommercialPromotionCalendar,
  BillingCommercialPromotionCalendarStage,
  BillingCommercialPromotionConditionsSnapshot,
} from "../../types/billing-commercial-promotion";
import type {
  PromotionCancellationPhase,
  PromotionLifecyclePlannedTransition,
  PromotionLifecycleReconciliationPlan,
} from "../../types/billing-commercial-promotion-lifecycle";
import { resolvePromotionStage } from "./billing-commercial-promotion-calendar";
import { commercialStatusSequence } from "./billing-commercial-promotion-policy";

const terminal = new Set<BillingCommercialPromotionAdhesionStatus>(["CANCELLED", "COMPLETED"]);

const commercialIndex = (
  sequence: readonly BillingCommercialPromotionCommercialStatus[],
  status: BillingCommercialPromotionCommercialStatus,
): number => sequence.indexOf(status);

const nextCommercial = (
  sequence: readonly BillingCommercialPromotionCommercialStatus[],
  current: BillingCommercialPromotionCommercialStatus,
): BillingCommercialPromotionCommercialStatus | null => {
  const index = commercialIndex(sequence, current);
  if (index < 0) {
    return null;
  }
  return sequence[index + 1] ?? null;
};

export const hasValidContractualAcceptance = (input: {
  acceptance: { termsVersion: string; conditionsDigest: string } | null;
  adhesionTermsVersion: string;
  adhesionConditionsDigest: string;
}): boolean =>
  Boolean(
    input.acceptance &&
      input.acceptance.termsVersion.trim() === input.adhesionTermsVersion.trim() &&
      input.acceptance.conditionsDigest.trim().toLowerCase() ===
        input.adhesionConditionsDigest.trim().toLowerCase(),
  );

export const acceptanceRequiredBeforeCommercialStatus = (
  stages: readonly BillingCommercialPromotionCalendarStage[],
  target: BillingCommercialPromotionCommercialStatus,
): boolean => {
  const stage = [...stages]
    .sort((left, right) => left.stageOrder - right.stageOrder)
    .find((row) => stageKindToCommercialStatus(row.stageKind) === target);
  if (!stage) {
    return target === "PAID_COMMITMENT";
  }
  return stage.contractualCommitment || stage.stageKind === "PAID_COMMITMENT";
};

export const firstCommitmentStageStartOn = (
  stages: readonly BillingCommercialPromotionCalendarStage[],
): string | null => {
  const stage = [...stages]
    .sort((left, right) => left.stageOrder - right.stageOrder)
    .find((row) => row.contractualCommitment || row.stageKind === "PAID_COMMITMENT");
  return stage?.startsOn ?? null;
};

export const resolveIdealAdhesionStatus = (input: {
  calendar: BillingCommercialPromotionCalendar;
  calendarDate: string;
}): BillingCommercialPromotionAdhesionStatus => {
  const resolution = resolvePromotionStage({
    calendar: input.calendar,
    calendarDate: input.calendarDate,
  });
  if (resolution.position === "BEFORE_START") {
    return "PENDING";
  }
  if (resolution.position === "AFTER_END") {
    return "COMPLETED";
  }
  return stageKindToCommercialStatus(resolution.stage!.stageKind);
};

export const classifyCancellationPhase = (input: {
  status: BillingCommercialPromotionAdhesionStatus;
  calendarDate: string;
  calendar: BillingCommercialPromotionCalendar;
}): PromotionCancellationPhase => {
  if (input.calendarDate >= input.calendar.calendarEndsOn) {
    return "AFTER_CALENDAR_END";
  }
  if (
    input.status === "PENDING" ||
    input.status === "AWAITING_ACCEPTANCE" ||
    input.status === "COMPLETED" ||
    input.status === "CANCELLED"
  ) {
    return "PENDING_OR_NON_COMMERCIAL";
  }
  if (input.status === "TRIAL") {
    return "TRIAL_NO_COMMITMENT";
  }
  if (input.status === "BONIFIED") {
    return "BONIFIED";
  }
  return "PAID_COMMITMENT";
};

const commercialStatusFromAdhesion = (
  status: BillingCommercialPromotionAdhesionStatus,
): BillingCommercialPromotionCommercialStatus | null => {
  if (status === "TRIAL" || status === "BONIFIED" || status === "PAID_COMMITMENT") {
    return status;
  }
  return null;
};

export const planAdhesionLifecycleReconciliation = (input: {
  currentStatus: BillingCommercialPromotionAdhesionStatus;
  acceptanceResumeStatus: BillingCommercialPromotionAdhesionStatus | null;
  stages: readonly BillingCommercialPromotionCalendarStage[];
  calendar: BillingCommercialPromotionCalendar;
  calendarDate: string;
  acceptance: { termsVersion: string; conditionsDigest: string } | null;
  adhesionTermsVersion: string;
  adhesionConditionsDigest: string;
}): PromotionLifecycleReconciliationPlan => {
  const sequence = commercialStatusSequence(input.stages);
  const ideal = resolveIdealAdhesionStatus({
    calendar: input.calendar,
    calendarDate: input.calendarDate,
  });
  const idealCommercial = commercialStatusFromAdhesion(ideal);
  const acceptanceOk = hasValidContractualAcceptance({
    acceptance: input.acceptance,
    adhesionTermsVersion: input.adhesionTermsVersion,
    adhesionConditionsDigest: input.adhesionConditionsDigest,
  });

  const transitions: PromotionLifecyclePlannedTransition[] = [];
  let status = input.currentStatus;
  let resume = input.acceptanceResumeStatus;

  for (let step = 0; step < 16; step += 1) {
    if (terminal.has(status)) {
      break;
    }

    if (status === ideal) {
      break;
    }

    if (status === "AWAITING_ACCEPTANCE") {
      if (!acceptanceOk || !resume) {
        break;
      }
      transitions.push({
        from: status,
        to: resume,
        acceptanceResumeStatus: null,
      });
      status = resume;
      resume = null;
      continue;
    }

    if (ideal === "PENDING") {
      break;
    }

    if (ideal === "COMPLETED") {
      const currentCommercial = commercialStatusFromAdhesion(status);
      const last = sequence[sequence.length - 1];
      if (status === "PENDING") {
        const first = sequence[0];
        if (acceptanceRequiredBeforeCommercialStatus(input.stages, first) && !acceptanceOk) {
          transitions.push({
            from: status,
            to: "AWAITING_ACCEPTANCE",
            acceptanceResumeStatus: first,
          });
          status = "AWAITING_ACCEPTANCE";
          resume = first;
          break;
        }
        transitions.push({ from: status, to: first, acceptanceResumeStatus: null });
        status = first;
        continue;
      }
      if (currentCommercial && currentCommercial !== last) {
        const upcoming = nextCommercial(sequence, currentCommercial);
        if (!upcoming) {
          break;
        }
        if (acceptanceRequiredBeforeCommercialStatus(input.stages, upcoming) && !acceptanceOk) {
          transitions.push({
            from: status,
            to: "AWAITING_ACCEPTANCE",
            acceptanceResumeStatus: upcoming,
          });
          status = "AWAITING_ACCEPTANCE";
          resume = upcoming;
          break;
        }
        transitions.push({ from: status, to: upcoming, acceptanceResumeStatus: null });
        status = upcoming;
        continue;
      }
      if (currentCommercial === last) {
        transitions.push({ from: status, to: "COMPLETED", acceptanceResumeStatus: null });
        status = "COMPLETED";
      }
      break;
    }

    if (!idealCommercial) {
      break;
    }

    if (status === "PENDING") {
      const first = sequence[0];
      if (commercialIndex(sequence, idealCommercial) < commercialIndex(sequence, first)) {
        break;
      }
      if (acceptanceRequiredBeforeCommercialStatus(input.stages, first) && !acceptanceOk) {
        transitions.push({
          from: status,
          to: "AWAITING_ACCEPTANCE",
          acceptanceResumeStatus: first,
        });
        break;
      }
      transitions.push({ from: status, to: first, acceptanceResumeStatus: null });
      status = first;
      continue;
    }

    const currentCommercial = commercialStatusFromAdhesion(status);
    if (!currentCommercial) {
      break;
    }
    if (currentCommercial === idealCommercial) {
      break;
    }
    if (commercialIndex(sequence, currentCommercial) > commercialIndex(sequence, idealCommercial)) {
      break;
    }

    const upcoming = nextCommercial(sequence, currentCommercial);
    if (!upcoming) {
      break;
    }
    if (commercialIndex(sequence, upcoming) > commercialIndex(sequence, idealCommercial)) {
      break;
    }
    if (acceptanceRequiredBeforeCommercialStatus(input.stages, upcoming) && !acceptanceOk) {
      transitions.push({
        from: status,
        to: "AWAITING_ACCEPTANCE",
        acceptanceResumeStatus: upcoming,
      });
      break;
    }
    transitions.push({ from: status, to: upcoming, acceptanceResumeStatus: null });
    status = upcoming;
  }

  return {
    calendarDate: input.calendarDate,
    idealCommercialStatus:
      ideal === "PENDING" || ideal === "COMPLETED"
        ? ideal
        : idealCommercial ?? "PENDING",
    transitions,
  };
};

export const countPaidMonthsInCalendar = (input: {
  conditions: BillingCommercialPromotionConditionsSnapshot;
  calendarDate: string;
}): { completedPaidMonths: number; remainingPaidMonths: number; consumedBonifiedMonths: number } => {
  const paidStage = input.conditions.calendar.stages.find(
    (stage) => stage.stageKind === "PAID_COMMITMENT",
  );
  const bonifiedStage = input.conditions.calendar.stages.find((stage) => stage.stageKind === "BONIFIED");
  let consumedBonifiedMonths = 0;
  if (bonifiedStage && input.calendarDate >= bonifiedStage.startsOn) {
    if (input.calendarDate >= bonifiedStage.endsOn) {
      consumedBonifiedMonths = bonifiedStage.periodCount;
    } else {
      consumedBonifiedMonths = 1;
    }
  }
  let completedPaidMonths = 0;
  let remainingPaidMonths = paidStage?.periodCount ?? 0;
  if (paidStage) {
    if (input.calendarDate < paidStage.startsOn) {
      completedPaidMonths = 0;
      remainingPaidMonths = paidStage.periodCount;
    } else if (input.calendarDate >= paidStage.endsOn) {
      completedPaidMonths = paidStage.periodCount;
      remainingPaidMonths = 0;
    } else {
      completedPaidMonths = 1;
      remainingPaidMonths = Math.max(paidStage.periodCount - completedPaidMonths, 0);
    }
  }
  return { completedPaidMonths, remainingPaidMonths, consumedBonifiedMonths };
};