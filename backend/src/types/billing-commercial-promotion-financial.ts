import type { BillingCommercialPromotionStageKind } from "../constants/billing-commercial-promotion";

export type PromotionAdhesionDebtAuthorization = {
  debtAuthorized: boolean;
  debtAuthorizationReasonCode: string | null;
};

export type PromotionAdhesionNonBillableEconomics = {
  billable: false;
  calendarDate: string;
  stageKind: BillingCommercialPromotionStageKind | null;
  reasonCode: string;
  debtAuthorization: PromotionAdhesionDebtAuthorization;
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
  debtAuthorization: PromotionAdhesionDebtAuthorization;
};

export type PromotionAdhesionPeriodEconomics =
  | PromotionAdhesionNonBillableEconomics
  | PromotionAdhesionBillableEconomics;