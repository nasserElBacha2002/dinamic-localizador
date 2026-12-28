import type { BillingCommercialPromotionStage } from "../../../types/billing-commercial-promotion";

/** Plantilla UI Argentina 2027 (borrador). No publicar ni activar desde automatismos. */
export const ARGENTINA_2027_PROMOTION_TEMPLATE = {
  promotionCode: "ARGENTINA_LAUNCH_2027",
  displayName: "Lanzamiento Argentina 2027",
  description: "Borrador de referencia: 1 mes de prueba, 2 bonificados y 12 pagos.",
  referenceCurrency: "ARS",
  referenceMonthlyAmount: "500000",
  termsVersion: "AR-2027-v2",
  stages: [
    {
      stageOrder: 1,
      stageKind: "TRIAL_NO_COMMITMENT",
      periodCount: 1,
      contractualCommitment: false,
    },
    {
      stageOrder: 2,
      stageKind: "BONIFIED",
      periodCount: 2,
      contractualCommitment: true,
    },
    {
      stageOrder: 3,
      stageKind: "PAID_COMMITMENT",
      periodCount: 12,
      contractualCommitment: true,
    },
  ] satisfies BillingCommercialPromotionStage[],
};