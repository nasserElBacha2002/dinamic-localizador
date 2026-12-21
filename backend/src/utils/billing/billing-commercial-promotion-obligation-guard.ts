import type sql from "mssql";
import { AppError } from "../../errors/app-error";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import {
  formatCivilDate,
  parseCivilDate,
  resolvePromotionStage,
} from "./billing-commercial-promotion-calendar";
import { parseStoredPromotionSnapshot } from "./billing-commercial-promotion-snapshot";
import { calendarDateInTimeZone } from "./billing-commercial-promotion-calendar";

/**
 * Blocks ordinary financial obligation generation when a linked promotion adhesion governs the period.
 */
export const assertOrdinaryObligationAllowedForPromotion = async (input: {
  companyId: string;
  billingSubscriptionId: string;
  contractPeriodStart: Date;
  transaction?: sql.Transaction;
}): Promise<void> => {
  const adhesion = await billingCommercialPromotionAdhesionRepository.findOpenBySubscriptionId(
    input.companyId,
    input.billingSubscriptionId,
    input.transaction ?? null,
  );
  if (!adhesion) {
    return;
  }

  const contractPeriodStartOn = formatCivilDate(
    parseCivilDate(input.contractPeriodStart.toISOString().slice(0, 10)),
  );
  if (adhesion.status === "CANCELLED" || adhesion.cancelledAt) {
    return;
  }

  const conditions = parseStoredPromotionSnapshot(
    adhesion.conditionsSnapshot,
    adhesion.conditionsDigest,
  );
  const stageResolution = resolvePromotionStage({
    calendar: conditions.calendar,
    calendarDate: contractPeriodStartOn,
  });

  if (stageResolution.position === "BEFORE_START" || stageResolution.position === "AFTER_END") {
    return;
  }

  const stage = stageResolution.stage;
  if (!stage) {
    throw new AppError(
      500,
      "BILLING_PROMOTION_CALENDAR_GAP",
      "El calendario promocional tiene un hueco en el período solicitado.",
    );
  }

  if (stage.stageKind === "TRIAL_NO_COMMITMENT" || stage.stageKind === "BONIFIED") {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
      "El período está cubierto por la promoción y no genera obligación ordinaria.",
    );
  }
  if (stage.stageKind !== "PAID_COMMITMENT") {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
      "El período está cubierto por la promoción y no genera obligación ordinaria.",
    );
  }

  const acceptance = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
    input.companyId,
    adhesion.id,
    input.transaction ?? null,
  );
  if (!acceptance) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
      "La deuda promocional requiere aceptación contractual válida.",
    );
  }
  if (acceptance.conditionsDigest.trim().toLowerCase() !== adhesion.conditionsDigest) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
      "La aceptación contractual no coincide con las condiciones vigentes.",
    );
  }
  if (adhesion.status !== "PAID_COMMITMENT") {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
      "La adhesión promocional no está en etapa de pago facturable.",
    );
  }
  if (!adhesion.commitmentStartedOn) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
      "El compromiso promocional aún no inició.",
    );
  }
  if (contractPeriodStartOn < adhesion.commitmentStartedOn) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
      "El período es anterior al inicio del compromiso aceptado.",
    );
  }
  const acceptanceOn = calendarDateInTimeZone(new Date(acceptance.acceptedAt), conditions.calendar.timeZone);
  if (acceptanceOn >= contractPeriodStartOn) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
      "La aceptación tardía requiere resolución administrativa antes de facturar.",
    );
  }
};