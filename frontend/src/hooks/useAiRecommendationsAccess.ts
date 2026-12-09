import { useCompanyCommercialWorkspace } from "./useCompanyCommercialWorkspace";

/**
 * Restricciones comerciales en las que el backend responde 403 a las recomendaciones con IA
 * (`assertCanUseTrialCostlyAiFeatures`): prueba activa y prueba vencida.
 */
const AI_BLOCKED_RESTRICTIONS = new Set(["TRIAL_LIMITS", "TRIAL_EXPIRED_READ_ONLY"]);

export function isAiRecommendationBlocked(operationalRestriction: string | null | undefined): boolean {
  return Boolean(operationalRestriction && AI_BLOCKED_RESTRICTIONS.has(operationalRestriction));
}

/**
 * DIN-595 (Q-35): no pedir recomendaciones con IA cuando el plan no las permite.
 * - `ready`: el workspace comercial ya respondió (bien o con error); hasta entonces no se pide nada.
 * - `blocked`: el plan está en prueba; los paneles muestran un aviso en lugar de pedir y recibir 403.
 * Si el workspace falla, no se bloquea (el backend sigue siendo la fuente de verdad).
 */
export function useAiRecommendationsAccess() {
  const workspaceQuery = useCompanyCommercialWorkspace();
  const blocked =
    workspaceQuery.isSuccess &&
    isAiRecommendationBlocked(workspaceQuery.data?.billingPolicy?.operationalRestriction);
  return {
    ready: workspaceQuery.isSuccess || workspaceQuery.isError,
    blocked,
  };
}
