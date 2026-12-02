import { BILLING_CUSTOM_PUBLIC_PLAN_CODE } from "../../constants/billing-public-offer";
import { BILLING_TRIAL_PLAN_CODE } from "../../constants/billing-trial";
import {
  defaultTrialDurationDays,
  defaultTrialLocationMax,
  defaultTrialSeatMax,
  defaultTrialWhatsappDailyOutbounds,
  defaultTrialWhatsappDailyTurns,
  defaultTrialWhatsappWeeklyOutbounds,
  defaultTrialWhatsappWeeklyTurns,
} from "../../constants/billing-trial";

export type CommercialCatalogSeedMode = "local" | "production";

export type CommercialCatalogSeedAction =
  | "upsert-public"
  | "unpublish"
  | "unpublish-and-deactivate"
  | "delete-unreferenced"
  | "unchanged";

export type CommercialCatalogPlanSnapshot = {
  id: string;
  planCode: string;
  displayName: string;
  isActive: boolean;
  isPublicForNewSubscription: boolean;
  referenced: boolean;
};

export class CommercialCatalogSeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommercialCatalogSeedError";
  }
}

export const isPublicOfferPlanCode = (planCode: string): boolean =>
  planCode === BILLING_TRIAL_PLAN_CODE || planCode === BILLING_CUSTOM_PUBLIC_PLAN_CODE;

export const assertCommercialCatalogPurgeAllowed = (input: {
  mode: CommercialCatalogSeedMode;
  purgeUnreferenced: boolean;
  nodeEnv: string | undefined;
}): void => {
  if (!input.purgeUnreferenced) {
    return;
  }
  if (input.mode === "production" || input.nodeEnv === "production") {
    throw new CommercialCatalogSeedError(
      "COMMERCIAL_CATALOG_PURGE_FORBIDDEN_IN_PRODUCTION",
    );
  }
  if (input.mode !== "local") {
    throw new CommercialCatalogSeedError("COMMERCIAL_CATALOG_PURGE_REQUIRES_LOCAL_TARGET");
  }
};

export const resolveCommercialCatalogSeedAction = (input: {
  plan: CommercialCatalogPlanSnapshot;
  mode: CommercialCatalogSeedMode;
  purgeUnreferenced: boolean;
}): CommercialCatalogSeedAction => {
  if (isPublicOfferPlanCode(input.plan.planCode)) {
    return "upsert-public";
  }
  if (input.mode === "production") {
    return input.plan.isPublicForNewSubscription ? "unpublish" : "unchanged";
  }
  if (input.purgeUnreferenced && !input.plan.referenced) {
    return "delete-unreferenced";
  }
  if (!input.plan.isActive && !input.plan.isPublicForNewSubscription) {
    return "unchanged";
  }
  return "unpublish-and-deactivate";
};

export const buildTrialPublicMarketing = () => ({
  displayName: "Prueba gratuita",
  description: "Prueba gratuita sin tarjeta de crédito. Los límites publicados siguen la política vigente del trial.",
  marketingBadge: "Sin tarjeta",
  marketingDrive: "Gratis y sin tarjeta de crédito",
  marketingDescription: null,
  marketingFeatures: [
    `${defaultTrialDurationDays()} días`,
    `Hasta ${defaultTrialSeatMax()} colaboradores`,
    `Hasta ${defaultTrialLocationMax()} ubicaciones operativas`,
    `WhatsApp: ${defaultTrialWhatsappDailyTurns()} turnos por día y ${defaultTrialWhatsappWeeklyTurns()} por semana`,
    `WhatsApp saliente: ${defaultTrialWhatsappDailyOutbounds()} por día y ${defaultTrialWhatsappWeeklyOutbounds()} por semana`,
  ],
  sortOrder: 10,
});

export const buildCustomPublicMarketing = () => ({
  displayName: "Plan a medida",
  description:
    "Condiciones comerciales negociables. Colaboradores y ubicaciones según contrato. Funcionalidades según contratación.",
  marketingBadge: "A convenir",
  marketingDrive: "Armamos la propuesta con tu operación",
  marketingDescription: null,
  marketingFeatures: [
    "Colaboradores según contrato",
    "Ubicaciones según contrato",
    "Funcionalidades según contratación",
  ],
  sortOrder: 20,
});
