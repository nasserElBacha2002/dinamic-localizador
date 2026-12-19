/**
 * DIN-642 phase 1 — reusable commercial promotion engine.
 * Durations live on each promotion's stages. Nothing here fixes a campaign length.
 */

export const BILLING_COMMERCIAL_PROMOTION_TIMEZONE = "America/Argentina/Buenos_Aires" as const;

export const BILLING_COMMERCIAL_PROMOTION_CONDITIONS_SCHEMA_VERSION = 1 as const;

/** Storage guard per stage. Not a commercial duration. */
export const BILLING_COMMERCIAL_PROMOTION_MAX_PERIODS_PER_STAGE = 600;

export const BILLING_COMMERCIAL_PROMOTION_STATUSES = [
  "DRAFT",
  "ACTIVE",
  "PAUSED",
  "EXPIRED",
  "ARCHIVED",
] as const;
export type BillingCommercialPromotionStatus =
  (typeof BILLING_COMMERCIAL_PROMOTION_STATUSES)[number];

export const BILLING_COMMERCIAL_PROMOTION_STAGE_KINDS = [
  "TRIAL_NO_COMMITMENT",
  "BONIFIED",
  "PAID_COMMITMENT",
] as const;
export type BillingCommercialPromotionStageKind =
  (typeof BILLING_COMMERCIAL_PROMOTION_STAGE_KINDS)[number];

export const BILLING_COMMERCIAL_PROMOTION_ADHESION_STATUSES = [
  "PENDING",
  "TRIAL",
  "AWAITING_ACCEPTANCE",
  "BONIFIED",
  "PAID_COMMITMENT",
  "COMPLETED",
  "CANCELLED",
] as const;
export type BillingCommercialPromotionAdhesionStatus =
  (typeof BILLING_COMMERCIAL_PROMOTION_ADHESION_STATUSES)[number];

export const BILLING_COMMERCIAL_PROMOTION_TERMINAL_ADHESION_STATUSES = [
  "COMPLETED",
  "CANCELLED",
] as const;

export const BILLING_COMMERCIAL_PROMOTION_EVENT_TYPES = [
  "CREATED",
  "DRAFT_UPDATED",
  "PUBLISHED",
  "PAUSED",
  "RESUMED",
  "EXPIRED",
  "ARCHIVED",
] as const;
export type BillingCommercialPromotionEventType =
  (typeof BILLING_COMMERCIAL_PROMOTION_EVENT_TYPES)[number];

export const BILLING_COMMERCIAL_PROMOTION_ADHESION_EVENT_TYPES = [
  "CREATED",
  "STATUS_CHANGED",
  "ACCEPTANCE_RECORDED",
  "CANCELLED",
  "LIFECYCLE_RECONCILED",
  "CANCELLATION_ASSESSED",
] as const;

/** Internal reconciliation actor placeholder when no human operator is involved. */
export const BILLING_PROMOTION_LIFECYCLE_SYSTEM_ACTOR_ID =
  "00000000-0000-4000-8000-000000000001" as const;
export type BillingCommercialPromotionAdhesionEventType =
  (typeof BILLING_COMMERCIAL_PROMOTION_ADHESION_EVENT_TYPES)[number];

export const BILLING_COMMERCIAL_PROMOTION_COMMERCIAL_STATUSES = [
  "TRIAL",
  "BONIFIED",
  "PAID_COMMITMENT",
] as const;
export type BillingCommercialPromotionCommercialStatus =
  (typeof BILLING_COMMERCIAL_PROMOTION_COMMERCIAL_STATUSES)[number];

/**
 * Explicit promotion lifecycle. ARCHIVED and the current status are terminal for that edge.
 * ACTIVE cannot jump to ARCHIVED: pause or expire first so a live offer is not hidden by accident.
 */
export const BILLING_COMMERCIAL_PROMOTION_STATUS_TRANSITIONS: Record<
  BillingCommercialPromotionStatus,
  readonly BillingCommercialPromotionStatus[]
> = {
  DRAFT: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["PAUSED", "EXPIRED"],
  PAUSED: ["ACTIVE", "EXPIRED", "ARCHIVED"],
  EXPIRED: ["ARCHIVED"],
  ARCHIVED: [],
};

export const stageKindToCommercialStatus = (
  kind: BillingCommercialPromotionStageKind,
): BillingCommercialPromotionCommercialStatus => {
  switch (kind) {
    case "TRIAL_NO_COMMITMENT":
      return "TRIAL";
    case "BONIFIED":
      return "BONIFIED";
    case "PAID_COMMITMENT":
      return "PAID_COMMITMENT";
  }
};
