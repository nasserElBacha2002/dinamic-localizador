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
import {
  addCalendarMonths,
  calendarDateInTimeZone,
  countContractualPeriodsInStage,
  resolvePromotionStage,
} from "./billing-commercial-promotion-calendar";
import {
  acceptanceGateResumeStatus,
  acceptanceRequiredBeforeCommercialStatus,
  commercialStatusSequence,
  hasValidContractualAcceptance,
} from "./billing-commercial-promotion-policy";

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

export {
  acceptanceRequiredBeforeCommercialStatus,
  hasValidContractualAcceptance,
} from "./billing-commercial-promotion-policy";

export const firstCommitmentStageStartOn = (
  stages: readonly BillingCommercialPromotionCalendarStage[],
): string | null => {
  const stage = [...stages]
    .sort((left, right) => left.stageOrder - right.stageOrder)
    .find((row) => row.contractualCommitment);
  return stage?.startsOn ?? null;
};

/** Effective commitment start: never before acceptance; on-time acceptance keeps the planned start. */
export const resolveEffectiveCommitmentStartedOn = (input: {
  plannedCommitmentStartOn: string;
  acceptedAt: Date;
  timeZone: string;
}): string => {
  const acceptanceOn = calendarDateInTimeZone(input.acceptedAt, input.timeZone);
  return acceptanceOn > input.plannedCommitmentStartOn
    ? acceptanceOn
    : input.plannedCommitmentStartOn;
};

export const resolvePostAcceptanceTransitionTarget = (
  resume: BillingCommercialPromotionAdhesionStatus,
  sequence: readonly BillingCommercialPromotionCommercialStatus[],
): BillingCommercialPromotionAdhesionStatus => {
  if (resume === "PENDING") {
    return sequence[0] ?? "PENDING";
  }
  return resume;
};

const commitmentEffectiveOnCalendar = (
  commitmentStartedOn: string | null,
  calendarDate: string,
): boolean => Boolean(commitmentStartedOn && calendarDate >= commitmentStartedOn);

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
  acceptance: { termsVersion: string; conditionsDigest: string; acceptedAt?: Date } | null;
  adhesionTermsVersion: string;
  adhesionConditionsDigest: string;
  commitmentStartedOn: string | null;
  referenceNow?: Date;
}): PromotionCancellationPhase => {
  if (input.calendarDate >= input.calendar.calendarEndsOn) {
    return "AFTER_CALENDAR_END";
  }

  const acceptanceOk = hasValidContractualAcceptance({
    acceptance: input.acceptance,
    adhesionTermsVersion: input.adhesionTermsVersion,
    adhesionConditionsDigest: input.adhesionConditionsDigest,
    referenceNow: input.referenceNow,
  });

  if (
    input.status === "PENDING" ||
    input.status === "AWAITING_ACCEPTANCE" ||
    input.status === "COMPLETED" ||
    input.status === "CANCELLED"
  ) {
    if (!acceptanceOk && !input.commitmentStartedOn) {
      return "PENDING_OR_NON_COMMERCIAL";
    }
  }

  const resolution = resolvePromotionStage({
    calendar: input.calendar,
    calendarDate: input.calendarDate,
  });

  if (resolution.position === "BEFORE_START") {
    return "PENDING_OR_NON_COMMERCIAL";
  }

  if (resolution.position === "IN_STAGE" && resolution.stage) {
    const commercial = stageKindToCommercialStatus(resolution.stage.stageKind);
    if (commercial === "PAID_COMMITMENT") {
      if (acceptanceOk && input.commitmentStartedOn) {
        return "PAID_COMMITMENT";
      }
      return "PENDING_OR_NON_COMMERCIAL";
    }
    if (commercial === "BONIFIED") {
      if (
        acceptanceOk &&
        commitmentEffectiveOnCalendar(input.commitmentStartedOn, input.calendarDate)
      ) {
        return "BONIFIED";
      }
      return input.status === "TRIAL" || resolution.stage.stageKind === "TRIAL_NO_COMMITMENT"
        ? "TRIAL_NO_COMMITMENT"
        : "PENDING_OR_NON_COMMERCIAL";
    }
    return "TRIAL_NO_COMMITMENT";
  }

  if (input.status === "TRIAL" && acceptanceOk) {
    const ideal = resolveIdealAdhesionStatus({
      calendar: input.calendar,
      calendarDate: input.calendarDate,
    });
    if (ideal === "BONIFIED" || ideal === "PAID_COMMITMENT") {
      return ideal === "PAID_COMMITMENT" && input.commitmentStartedOn
        ? "PAID_COMMITMENT"
        : "BONIFIED";
    }
  }

  if (!acceptanceOk && !input.commitmentStartedOn) {
    if (input.status === "TRIAL") {
      return "TRIAL_NO_COMMITMENT";
    }
    return "PENDING_OR_NON_COMMERCIAL";
  }

  if (
    input.status === "BONIFIED" &&
    acceptanceOk &&
    commitmentEffectiveOnCalendar(input.commitmentStartedOn, input.calendarDate)
  ) {
    return "BONIFIED";
  }
  if (input.status === "PAID_COMMITMENT" && acceptanceOk) {
    return "PAID_COMMITMENT";
  }
  return "PENDING_OR_NON_COMMERCIAL";
};

const commercialStatusFromAdhesion = (
  status: BillingCommercialPromotionAdhesionStatus,
): BillingCommercialPromotionCommercialStatus | null => {
  if (status === "TRIAL" || status === "BONIFIED" || status === "PAID_COMMITMENT") {
    return status;
  }
  return null;
};

const planAcceptanceGate = (
  from: BillingCommercialPromotionAdhesionStatus,
): PromotionLifecyclePlannedTransition => ({
  from,
  to: "AWAITING_ACCEPTANCE",
  acceptanceResumeStatus: acceptanceGateResumeStatus(from),
});

export const planAdhesionLifecycleReconciliation = (input: {
  currentStatus: BillingCommercialPromotionAdhesionStatus;
  acceptanceResumeStatus: BillingCommercialPromotionAdhesionStatus | null;
  stages: readonly BillingCommercialPromotionCalendarStage[];
  calendar: BillingCommercialPromotionCalendar;
  calendarDate: string;
  acceptance: { termsVersion: string; conditionsDigest: string; acceptedAt?: Date } | null;
  adhesionTermsVersion: string;
  adhesionConditionsDigest: string;
  referenceNow?: Date;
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
    referenceNow: input.referenceNow,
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
      const afterAcceptance = resolvePostAcceptanceTransitionTarget(resume, sequence);
      transitions.push({
        from: status,
        to: afterAcceptance,
        acceptanceResumeStatus: null,
      });
      status = afterAcceptance;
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
          resume = acceptanceGateResumeStatus(status);
          transitions.push(planAcceptanceGate(status));
          status = "AWAITING_ACCEPTANCE";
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
          resume = acceptanceGateResumeStatus(status);
          transitions.push(planAcceptanceGate(status));
          status = "AWAITING_ACCEPTANCE";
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
        transitions.push(planAcceptanceGate(status));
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
      transitions.push(planAcceptanceGate(status));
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
  commitmentStartedOn?: string | null;
}): { completedPaidMonths: number; remainingPaidMonths: number; consumedBonifiedMonths: number } => {
  const calendar = input.conditions.calendar;
  const date = input.calendarDate;
  const commitmentStartedOn = input.commitmentStartedOn ?? null;
  let completedPaidMonths = 0;
  let remainingPaidMonths = 0;
  let consumedBonifiedMonths = 0;

  for (const stage of calendar.stages) {
    const counts = countContractualPeriodsInStage(stage, date);
    if (stage.stageKind === "PAID_COMMITMENT") {
      completedPaidMonths += counts.completed;
      remainingPaidMonths += counts.remaining;
    }
    if (stage.stageKind === "BONIFIED" && commitmentStartedOn) {
      for (let index = 0; index < stage.periodCount; index += 1) {
        const periodStart = addCalendarMonths(stage.startsOn, index);
        const periodEnd = addCalendarMonths(stage.startsOn, index + 1);
        if (date < periodEnd) {
          break;
        }
        if (commitmentStartedOn <= periodStart) {
          consumedBonifiedMonths += 1;
        }
      }
    }
  }

  return { completedPaidMonths, remainingPaidMonths, consumedBonifiedMonths };
};