import type { BillingCommercialPromotionStageKind } from "../constants/billing-commercial-promotion";

export type PromotionAdhesionNonBillableEconomics = {
  billable: false;
  calendarDate: string;
  stageKind: BillingCommercialPromotionStageKind | null;
  reasonCode: string;
};

export type PromotionAdhesionBillableEconomics = {
  billable: true;
  calendarDate: string;
  stageKind: BillingCommercialPromotionStageKind;
  contractAmount: string;
  contractCurrency: string;
  promotionId: string;
  adhesionId: string;
  termsVersion: string;
  conditionsDigest: string;
};

export type PromotionAdhesionPeriodEconomics =
  | PromotionAdhesionNonBillableEconomics
  | PromotionAdhesionBillableEconomics;