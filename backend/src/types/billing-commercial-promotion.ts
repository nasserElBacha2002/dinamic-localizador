import type {
  BillingCommercialPromotionAdhesionEventType,
  BillingCommercialPromotionAdhesionStatus,
  BillingCommercialPromotionCommercialStatus,
  BillingCommercialPromotionEventType,
  BillingCommercialPromotionStageKind,
  BillingCommercialPromotionStatus,
} from "../constants/billing-commercial-promotion";

export type BillingCommercialPromotionStageInput = {
  stageOrder: number;
  stageKind: BillingCommercialPromotionStageKind;
  periodCount: number;
  contractualCommitment: boolean;
};

export type BillingCommercialPromotionCalendarStage = BillingCommercialPromotionStageInput & {
  startsOn: string;
  endsOn: string;
};

export type BillingCommercialPromotionCalendar = {
  timeZone: string;
  effectiveStartOn: string;
  calendarEndsOn: string;
  commitmentEndsOn: string | null;
  paidPeriodStartsOn: string | null;
  stages: BillingCommercialPromotionCalendarStage[];
};

export type BillingCommercialPromotionStagePosition =
  | "BEFORE_START"
  | "IN_STAGE"
  | "AFTER_END";

export type BillingCommercialPromotionCancellationPolicySnapshot =
  | { kind: "NONE" }
  | { kind: "RECOVER_BONIFIED" }
  | { kind: "FIXED_MONTHS"; months: number }
  | { kind: "PERCENT_REMAINING"; percent: string };

export type BillingCommercialPromotionConditionsSnapshot = {
  schemaVersion: number;
  promotionId: string;
  promotionCode: string;
  termsVersion: string;
  billingPlanId: string;
  billingPlanCode: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  stages: BillingCommercialPromotionStageInput[];
  calendar: BillingCommercialPromotionCalendar;
  /** Optional; older snapshots omit it and resolve as UNDEFINED at runtime. */
  cancellationPolicy?: BillingCommercialPromotionCancellationPolicySnapshot;
};

export type BillingCommercialPromotionRecord = {
  id: string;
  promotionCode: string;
  displayName: string;
  description: string | null;
  status: BillingCommercialPromotionStatus;
  adhesionOpensAt: string | null;
  adhesionClosesAt: string | null;
  billingPlanId: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  termsVersion: string;
  cancellationPolicyJson: string | null;
  /** When true, promotion may be exposed on the public marketing site (still requires ACTIVE + adhesion window). */
  publicWebsiteEnabled: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
};

export type BillingCommercialPromotionDetails = BillingCommercialPromotionRecord & {
  stages: BillingCommercialPromotionStageInput[];
};

export type BillingCommercialPromotionEventRecord = {
  id: string;
  promotionId: string;
  eventType: BillingCommercialPromotionEventType;
  fromStatus: BillingCommercialPromotionStatus | null;
  toStatus: BillingCommercialPromotionStatus | null;
  actorUserId: string;
  occurredAt: string;
  payloadJson: string | null;
};

export type BillingCommercialPromotionAdhesionRecord = {
  id: string;
  companyId: string;
  billingSubscriptionId: string | null;
  promotionId: string;
  termsVersion: string;
  conditionsSnapshot: string;
  conditionsDigest: string;
  status: BillingCommercialPromotionAdhesionStatus;
  acceptanceResumeStatus: BillingCommercialPromotionAdhesionStatus | null;
  effectiveStartOn: string;
  registeredAt: string;
  commitmentEndsOn: string | null;
  commitmentStartedOn: string | null;
  paidPeriodStartsOn: string | null;
  calendarEndsOn: string;
  idempotencyKey: string;
  createdByUserId: string;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  cancellationReason: string | null;
  cancellationIdempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BillingCommercialPromotionAcceptanceRecord = {
  id: string;
  companyId: string;
  adhesionId: string;
  acceptedByUserId: string;
  acceptedAt: string;
  termsVersion: string;
  conditionsSnapshot: string;
  conditionsDigest: string;
  idempotencyKey: string;
  createdAt: string;
};

export type BillingCommercialPromotionAdhesionEventRecord = {
  id: string;
  companyId: string;
  adhesionId: string;
  eventType: BillingCommercialPromotionAdhesionEventType;
  fromStatus: BillingCommercialPromotionAdhesionStatus | null;
  toStatus: BillingCommercialPromotionAdhesionStatus | null;
  actorUserId: string;
  occurredAt: string;
  idempotencyKey: string | null;
  payloadJson: string | null;
};

export type BillingCommercialPromotionAdhesionView = {
  adhesion: BillingCommercialPromotionAdhesionRecord;
  stages: BillingCommercialPromotionCalendarStage[];
  acceptance: BillingCommercialPromotionAcceptanceRecord | null;
  conditions: BillingCommercialPromotionConditionsSnapshot;
  referenceNow: string;
  calendarDate: string;
  stageOnReferenceDate: {
    position: BillingCommercialPromotionStagePosition;
    stage: BillingCommercialPromotionCalendarStage | null;
  };
};

export type BillingCommercialPromotionMutationResult<T> = {
  record: T;
  idempotentReplay: boolean;
};

export type CommercialStatusSequence = BillingCommercialPromotionCommercialStatus[];
