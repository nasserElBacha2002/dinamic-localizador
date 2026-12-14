import type { CommercialModality, CommercialOnboardingModality } from "../../../types/billing-company-commercial";

const MODALITY_LABEL: Record<CommercialModality, string> = {
  TRIAL: "Prueba gratuita",
  STANDARD: "Estándar",
  CUSTOM: "Personalizado",
  EXEMPTION_TEMP: "Exención temporal",
  EXEMPTION_PERM: "Exención permanente",
  TRIAL_EXPIRED_READ_ONLY: "Prueba vencida (solo lectura)",
  LEGACY_UNMARKED: "Sin marcar",
};

const ONBOARDING_MODALITY_LABEL: Record<CommercialOnboardingModality, string> = {
  TRIAL: "Prueba gratuita",
  STANDARD: "Estándar (con suscripción)",
  CUSTOM: "Personalizado (con suscripción)",
  EXEMPTION_TEMP: "Exención temporal",
  EXEMPTION_PERM: "Exención permanente",
};

const OPERATIONAL_RESTRICTION_LABEL: Record<
  NonNullable<import("../../../types/billing-company-commercial").CompanyBillingPolicy["operationalRestriction"]>,
  string
> = {
  NONE: "Sin restricción",
  TRIAL_LIMITS: "Límites de prueba",
  TRIAL_EXPIRED_READ_ONLY: "Solo lectura (prueba vencida)",
  FINANCIAL_PAYMENT_SUSPENDED: "Suspendido por mora de pago",
};

export function formatCommercialModality(modality: CommercialModality | undefined): string {
  if (!modality) return "—";
  return MODALITY_LABEL[modality] ?? modality;
}

export function formatOnboardingModality(modality: CommercialOnboardingModality): string {
  return ONBOARDING_MODALITY_LABEL[modality] ?? modality;
}

export function formatOperationalRestriction(
  restriction: import("../../../types/billing-company-commercial").CompanyBillingPolicy["operationalRestriction"],
): string {
  if (!restriction) return "—";
  return OPERATIONAL_RESTRICTION_LABEL[restriction] ?? restriction;
}