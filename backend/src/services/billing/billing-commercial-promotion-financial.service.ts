/**
 * DIN-642 Fase 2 — internal bridge from promotion adhesions to billable economics.
 * Not wired to recurring billing cron (Phase 3).
 */
import { AppError } from "../../errors/app-error";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import type { PromotionAdhesionPeriodEconomics } from "../../types/billing-commercial-promotion-financial";
import {
  assertSameCompany,
  normalizeUuid,
} from "../../utils/billing/billing-commercial-promotion-policy";
import { resolvePromotionStage } from "../../utils/billing/billing-commercial-promotion-calendar";
import { parseStoredPromotionSnapshot } from "../../utils/billing/billing-commercial-promotion-snapshot";
import { parseCivilDate, formatCivilDate } from "../../utils/billing/billing-commercial-promotion-calendar";

import type { BillingCommercialPromotionStageKind } from "../../constants/billing-commercial-promotion";

const nonBillable = (input: {
  calendarDate: string;
  stageKind: BillingCommercialPromotionStageKind | null;
  reasonCode: string;
}): PromotionAdhesionPeriodEconomics => ({
  billable: false,
  calendarDate: input.calendarDate,
  stageKind: input.stageKind,
  reasonCode: input.reasonCode,
});

export const billingCommercialPromotionFinancialService = {
  async resolveAdhesionPeriodEconomics(input: {
    companyId: string;
    adhesionId: string;
    /** Civil period anchor (YYYY-MM-DD) in the promotion calendar, usually contract period start. */
    contractPeriodStartOn: string;
    requireContractualAcceptance?: boolean;
  }): Promise<PromotionAdhesionPeriodEconomics> {
    const companyId = normalizeUuid(
      input.companyId,
      "BILLING_PROMOTION_INVALID_COMPANY",
      "Empresa inválida.",
    );
    const adhesionId = normalizeUuid(
      input.adhesionId,
      "BILLING_PROMOTION_INVALID_ADHESION",
      "Adhesión inválida.",
    );
    const contractPeriodStartOn = formatCivilDate(parseCivilDate(input.contractPeriodStartOn));

    const adhesion = await billingCommercialPromotionAdhesionRepository.findById(
      companyId,
      adhesionId,
    );
    if (!adhesion) {
      throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
    }
    assertSameCompany(adhesion.companyId, companyId);

    if (adhesion.status === "CANCELLED" || adhesion.cancelledAt) {
      return nonBillable({
        calendarDate: contractPeriodStartOn,
        stageKind: null,
        reasonCode: "ADHESION_CANCELLED",
      });
    }

    const conditions = parseStoredPromotionSnapshot(
      adhesion.conditionsSnapshot,
      adhesion.conditionsDigest,
    );
    const stageResolution = resolvePromotionStage({
      calendar: conditions.calendar,
      calendarDate: contractPeriodStartOn,
    });

    if (stageResolution.position === "BEFORE_START") {
      return nonBillable({
        calendarDate: stageResolution.calendarDate,
        stageKind: null,
        reasonCode: "BEFORE_ADHESION_CALENDAR",
      });
    }
    if (stageResolution.position === "AFTER_END") {
      return nonBillable({
        calendarDate: stageResolution.calendarDate,
        stageKind: null,
        reasonCode: "AFTER_ADHESION_CALENDAR",
      });
    }

    const stage = stageResolution.stage;
    if (!stage) {
      throw new AppError(
        500,
        "BILLING_PROMOTION_CALENDAR_GAP",
        "El calendario de la adhesión tiene un hueco entre etapas.",
      );
    }

    if (stage.stageKind === "TRIAL_NO_COMMITMENT") {
      return nonBillable({
        calendarDate: stageResolution.calendarDate,
        stageKind: stage.stageKind,
        reasonCode: "TRIAL_PERIOD",
      });
    }

    if (stage.stageKind === "BONIFIED") {
      return nonBillable({
        calendarDate: stageResolution.calendarDate,
        stageKind: stage.stageKind,
        reasonCode: "BONIFIED_PERIOD",
      });
    }

    if (stage.stageKind !== "PAID_COMMITMENT") {
      return nonBillable({
        calendarDate: stageResolution.calendarDate,
        stageKind: stage.stageKind,
        reasonCode: "STAGE_NOT_BILLABLE",
      });
    }

    const requireAcceptance = input.requireContractualAcceptance ?? true;
    if (requireAcceptance && adhesion.status === "AWAITING_ACCEPTANCE") {
      throw new AppError(
        409,
        "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
        "La adhesión requiere aceptación contractual antes de generar deuda.",
      );
    }

    if (requireAcceptance) {
      const acceptance = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
        companyId,
        adhesionId,
      );
      if (!acceptance || acceptance.conditionsDigest !== adhesion.conditionsDigest) {
        throw new AppError(
          409,
          "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
          "No hay aceptación contractual vigente para esta adhesión.",
        );
      }
    }

    return {
      billable: true,
      calendarDate: stageResolution.calendarDate,
      stageKind: stage.stageKind,
      contractAmount: conditions.referenceMonthlyAmount,
      contractCurrency: conditions.referenceCurrency,
      promotionId: adhesion.promotionId,
      adhesionId: adhesion.id,
      termsVersion: adhesion.termsVersion,
      conditionsDigest: adhesion.conditionsDigest,
    };
  },
};