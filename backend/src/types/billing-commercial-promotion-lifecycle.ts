import type {
  BillingCommercialPromotionAdhesionStatus,
  BillingCommercialPromotionCommercialStatus,
} from "../constants/billing-commercial-promotion";
import type { BillingCommercialPromotionCalendarStage } from "./billing-commercial-promotion";

export type PromotionCancellationPhase =
  | "TRIAL_NO_COMMITMENT"
  | "BONIFIED"
  | "PAID_COMMITMENT"
  | "AFTER_CALENDAR_END"
  | "PENDING_OR_NON_COMMERCIAL";

export type PromotionCancellationPolicyKind =
  | "UNDEFINED"
  | "NONE"
  | "RECOVER_BONIFIED"
  | "FIXED_MONTHS"
  | "PERCENT_REMAINING";

export type PromotionCancellationPolicyDefinition =
  | { kind: "UNDEFINED" }
  | { kind: "NONE" }
  | { kind: "RECOVER_BONIFIED" }
  | { kind: "FIXED_MONTHS"; months: number }
  | { kind: "PERCENT_REMAINING"; percent: string };

export type PromotionCancellationPenaltyBreakdownLine = {
  code: string;
  label: string;
  amount: string;
  currency: string;
};

export type PromotionCancellationPenaltyAssessment = {
  phase: PromotionCancellationPhase;
  policy: PromotionCancellationPolicyDefinition;
  requiresAdministrativeResolution: boolean;
  contractCurrency: string;
  settlementCurrency: string | null;
  totalPenaltyAmount: string | null;
  breakdown: PromotionCancellationPenaltyBreakdownLine[];
  remainingPaidMonths: number;
  consumedBonifiedMonths: number;
  completedPaidMonths: number;
};

export type PromotionLifecyclePlannedTransition = {
  from: BillingCommercialPromotionAdhesionStatus;
  to: BillingCommercialPromotionAdhesionStatus;
  acceptanceResumeStatus: BillingCommercialPromotionAdhesionStatus | null;
};

export type PromotionLifecycleReconciliationPlan = {
  calendarDate: string;
  idealCommercialStatus: BillingCommercialPromotionCommercialStatus | "PENDING" | "COMPLETED";
  transitions: PromotionLifecyclePlannedTransition[];
};

export type PromotionLifecycleReconciliationResult = {
  adhesionId: string;
  calendarDate: string;
  dryRun: boolean;
  appliedTransitions: PromotionLifecyclePlannedTransition[];
  finalStatus: BillingCommercialPromotionAdhesionStatus;
  errors: string[];
};