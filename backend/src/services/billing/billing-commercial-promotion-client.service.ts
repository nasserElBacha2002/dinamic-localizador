import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import type { BillingCommercialPromotionAdhesionView } from "../../types/billing-commercial-promotion";
import { resolveCancellationPolicyFromSnapshot } from "../../utils/billing/billing-commercial-promotion-cancellation-penalty";
import { listPromotionAcceptanceBlockers } from "../../utils/billing/billing-commercial-promotion-adhesion-integration";
import { systemLogger } from "../../utils/system-logs/logger";
import { billingCommercialPromotionHttpService } from "./billing-commercial-promotion-http.service";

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

const cancellationPolicyLabel = (
  view: BillingCommercialPromotionAdhesionView | null,
): string => {
  if (!view) {
    return "—";
  }
  const policy = resolveCancellationPolicyFromSnapshot(view.conditions);
  if (!policy) {
    return "Pendiente de definición";
  }
  if (policy.kind === "UNDEFINED") {
    return "Pendiente de definición";
  }
  switch (policy.kind) {
    case "NONE":
      return "Sin penalidad contractual definida";
    case "RECOVER_BONIFIED":
      return "Recuperación de meses bonificados consumidos";
    case "FIXED_MONTHS":
      return `Penalidad por ${policy.months} mes(es) fijo(s)`;
    case "PERCENT_REMAINING":
      return `Penalidad del ${policy.percent}% del compromiso restante`;
    default:
      return "Pendiente de definición";
  }
};

const emptyPortalContext = (): CompanyPromotionPortalContext => ({
  adhesion: null,
  promotionDisplayName: null,
  promotionCode: null,
  cancellationPolicyLabel: "—",
  acceptanceRequired: false,
  acceptanceRecorded: false,
  acceptanceBlockers: [],
  pendingCancellationRequest: null,
});

const parseCancellationRequestReason = (payloadJson: string | null): string | null => {
  if (!payloadJson) {
    return null;
  }
  try {
    const parsed = JSON.parse(payloadJson) as { reason?: unknown };
    return typeof parsed.reason === "string" && parsed.reason.trim() ? parsed.reason.trim() : null;
  } catch {
    return null;
  }
};

export const billingCommercialPromotionClientService = {
  async getPortalContext(companyId: string): Promise<CompanyPromotionPortalContext> {
    try {
      const adhesion = await billingCommercialPromotionHttpService.getPrimaryCompanyAdhesionView({
        companyId,
      });
      let promotionDisplayName: string | null = null;
      let promotionCode: string | null = null;
      if (adhesion) {
        const promotion = await billingCommercialPromotionRepository.findById(
          adhesion.adhesion.promotionId,
        );
        promotionDisplayName = promotion?.displayName ?? null;
        promotionCode = promotion?.promotionCode ?? null;
      }
      const acceptance = adhesion?.acceptance ?? null;
      const acceptanceBlockers = adhesion ? listPromotionAcceptanceBlockers(adhesion.conditions) : [];
      const acceptanceEligibleStatuses =
        adhesion?.adhesion.status === "AWAITING_ACCEPTANCE" || adhesion?.adhesion.status === "TRIAL";
      const acceptanceRequired =
        adhesion != null &&
        acceptanceEligibleStatuses &&
        acceptance == null &&
        acceptanceBlockers.length === 0;
      let pendingCancellationRequest: CompanyPromotionPortalContext["pendingCancellationRequest"] = null;
      if (
        adhesion &&
        adhesion.adhesion.status !== "CANCELLED" &&
        adhesion.adhesion.status !== "COMPLETED"
      ) {
        const requestEvent =
          await billingCommercialPromotionAdhesionRepository.findLatestCancellationRequest(
            companyId,
            adhesion.adhesion.id,
          );
        if (requestEvent) {
          pendingCancellationRequest = {
            occurredAt: new Date(requestEvent.occurredAt).toISOString(),
            reason: parseCancellationRequestReason(requestEvent.payloadJson),
          };
        }
      }
      return {
        adhesion,
        promotionDisplayName,
        promotionCode,
        cancellationPolicyLabel: cancellationPolicyLabel(adhesion),
        acceptanceRequired,
        acceptanceRecorded: Boolean(acceptance),
        acceptanceBlockers,
        pendingCancellationRequest,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const missingStorage =
        message.includes("Invalid object name") ||
        message.includes("billing_commercial_promotion") ||
        message.includes("50199");
      if (!missingStorage) {
        throw error;
      }
      systemLogger.warn({
        module: "billing-commercial-promotion-client",
        message:
          "No se pudo resolver el contexto promocional del portal financiero; se omite sin bloquear el resumen.",
        event: "financial-portal.promotion-context-failed",
        companyId,
        error: message,
      });
      return emptyPortalContext();
    }
  },

  async listBenefitProjection(companyId: string) {
    const adhesion = await billingCommercialPromotionAdhesionRepository.findLatestForCompany(companyId);
    if (!adhesion || adhesion.status === "CANCELLED") {
      return { source: "NONE" as const, stages: [] as Array<{ stageKind: string; startsOn: string; endsOn: string }> };
    }
    const stages = await billingCommercialPromotionAdhesionRepository.listStages(companyId, adhesion.id);
    return {
      source: "PROMOTION" as const,
      promotionId: adhesion.promotionId,
      adhesionId: adhesion.id,
      stages: stages.map((stage) => ({
        stageKind: stage.stageKind,
        startsOn: stage.startsOn,
        endsOn: stage.endsOn,
        contractualCommitment: stage.contractualCommitment,
      })),
    };
  },
};