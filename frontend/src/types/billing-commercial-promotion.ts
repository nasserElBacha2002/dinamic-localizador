export type BillingCommercialPromotionStatus =
  | "DRAFT"
  | "ACTIVE"
  | "PAUSED"
  | "EXPIRED"
  | "ARCHIVED";

export type BillingCommercialPromotionStageKind =
  | "TRIAL_NO_COMMITMENT"
  | "BONIFIED"
  | "PAID_COMMITMENT";

export type BillingCommercialPromotionStage = {
  stageOrder: number;
  stageKind: BillingCommercialPromotionStageKind;
  periodCount: number;
  contractualCommitment: boolean;
};

export type BillingCommercialPromotionDetails = {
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
  publicWebsiteEnabled: boolean;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  stages: BillingCommercialPromotionStage[];
  adhesionCount?: number;
};

export type BillingCommercialPromotionListResult = {
  items: BillingCommercialPromotionDetails[];
  total: number;
  limit: number;
  offset: number;
};

export type BillingCommercialPromotionAdhesionListItem = {
  adhesionId: string;
  promotionId: string;
  promotionCode: string;
  promotionDisplayName: string;
  status: string;
  effectiveStartOn: string;
  calendarEndsOn: string;
  termsVersion: string;
  updatedAt: string;
};

export type BillingCommercialPromotionAdhesionListResult = {
  items: BillingCommercialPromotionAdhesionListItem[];
  total: number;
  limit: number;
  offset: number;
};

export type BillingCommercialPromotionCalendarStage = BillingCommercialPromotionStage & {
  startsOn: string;
  endsOn: string;
};

export type BillingCommercialPromotionAdhesionView = {
  adhesion: {
    id: string;
    companyId: string;
    promotionId: string;
    termsVersion: string;
    status: string;
    effectiveStartOn: string;
    commitmentEndsOn: string | null;
    commitmentStartedOn: string | null;
    paidPeriodStartsOn: string | null;
    calendarEndsOn: string;
    conditionsDigest: string;
  };
  stages: BillingCommercialPromotionCalendarStage[];
  acceptance: {
    id: string;
    acceptedAt: string;
    termsVersion: string;
    conditionsDigest: string;
  } | null;
  conditions: {
    billingPlanCode?: string;
    billingPlanId?: string;
    referenceCurrency: string;
    referenceMonthlyAmount: string;
    termsVersion: string;
    calendar: {
      paidPeriodStartsOn: string | null;
      commitmentEndsOn: string | null;
    };
  };
  calendarDate: string;
  stageOnReferenceDate: {
    position: string;
    stage: BillingCommercialPromotionCalendarStage | null;
  };
};

export type CreatePromotionInput = {
  promotionCode: string;
  displayName: string;
  description?: string | null;
  adhesionOpensAt?: string | null;
  adhesionClosesAt?: string | null;
  billingPlanId: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  termsVersion: string;
  stages: BillingCommercialPromotionStage[];
  cancellationPolicy?: unknown;
};

export type CreatePromotionAdhesionInput = {
  promotionId: string;
  billingSubscriptionId: string;
  effectiveStartOn: string;
  idempotencyKey: string;
};

export type RecordPromotionAcceptanceInput = {
  idempotencyKey: string;
  termsVersion: string;
  conditionsDigest: string;
};

export type CompanyPromotionPortalContext = {
  adhesion: BillingCommercialPromotionAdhesionView | null;
  promotionDisplayName: string | null;
  promotionCode: string | null;
  cancellationPolicyLabel: string;
  acceptanceRequired: boolean;
  acceptanceRecorded: boolean;
  acceptanceBlockers: string[];
  pendingCancellationRequest: {
    occurredAt: string;
    reason: string | null;
  } | null;
};