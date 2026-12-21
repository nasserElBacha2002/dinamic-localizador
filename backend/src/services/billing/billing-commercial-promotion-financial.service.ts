/**
 * DIN-642 Fase 2 — internal bridge from promotion adhesions to billable economics.
 */
import type sql from "mssql";
import { AppError } from "../../errors/app-error";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import type {
  PromotionAdhesionDebtAuthorization,
  PromotionAdhesionPeriodEconomics,
} from "../../types/billing-commercial-promotion-financial";
import {
  assertSameCompany,
  normalizeUuid,
} from "../../utils/billing/billing-commercial-promotion-policy";
import {
  calendarDateInTimeZone,
  formatCivilDate,
  parseCivilDate,
  resolvePromotionStage,
} from "../../utils/billing/billing-commercial-promotion-calendar";
import { parseStoredPromotionSnapshot } from "../../utils/billing/billing-commercial-promotion-snapshot";
import type { BillingCommercialPromotionStageKind } from "../../constants/billing-commercial-promotion";
import { adhesionGoverningCalendarEnd, civilRangesOverlap } from "../../utils/billing/billing-commercial-promotion-obligation-period";

const unauthorized = (reasonCode: string): PromotionAdhesionDebtAuthorization => ({
  debtAuthorized: false,
  debtAuthorizationReasonCode: reasonCode,
});

const authorized = (): PromotionAdhesionDebtAuthorization => ({
  debtAuthorized: true,
  debtAuthorizationReasonCode: null,
});

const nonBillable = (input: {
  calendarDate: string;
  stageKind: BillingCommercialPromotionStageKind | null;
  reasonCode: string;
  debtAuthorizationReasonCode?: string;
}): PromotionAdhesionPeriodEconomics => ({
  billable: false,
  calendarDate: input.calendarDate,
  stageKind: input.stageKind,
  reasonCode: input.reasonCode,
  debtAuthorization: unauthorized(input.debtAuthorizationReasonCode ?? input.reasonCode),
});

const paidStageEconomics = (input: {
  calendarDate: string;
  stageKind: BillingCommercialPromotionStageKind;
  contractAmount: string;
  contractCurrency: string;
  promotionId: string;
  adhesionId: string;
  termsVersion: string;
  conditionsDigest: string;
  debtAuthorization: PromotionAdhesionDebtAuthorization;
}): PromotionAdhesionPeriodEconomics => ({
  billable: true,
  calendarDate: input.calendarDate,
  stageKind: input.stageKind,
  contractAmount: input.contractAmount,
  contractCurrency: input.contractCurrency,
  promotionId: input.promotionId,
  adhesionId: input.adhesionId,
  termsVersion: input.termsVersion,
  conditionsDigest: input.conditionsDigest,
  debtAuthorization: input.debtAuthorization,
});

const assertPaidStageDebtAuthorization = async (input: {
  companyId: string;
  adhesionId: string;
  adhesionStatus: string;
  adhesionTermsVersion: string;
  conditionsDigest: string;
  contractPeriodStartOn: string;
  commitmentStartedOn: string | null;
  timeZone: string;
  transaction?: sql.Transaction | null;
}): Promise<PromotionAdhesionDebtAuthorization> => {
  if (input.adhesionStatus === "PENDING") {
    return unauthorized("ADHESION_PENDING");
  }
  if (input.adhesionStatus === "AWAITING_ACCEPTANCE") {
    return unauthorized("ACCEPTANCE_REQUIRED");
  }
  const terminal =
    input.adhesionStatus === "CANCELLED" || input.adhesionStatus === "COMPLETED";
  if (!terminal) {
    if (input.adhesionStatus === "TRIAL" || input.adhesionStatus === "BONIFIED") {
      return unauthorized("ADHESION_COMMERCIAL_STATUS_MISMATCH");
    }
    if (input.adhesionStatus !== "PAID_COMMITMENT") {
      return unauthorized("ADHESION_COMMERCIAL_STATUS_MISMATCH");
    }
  }

  const acceptance = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
    input.companyId,
    input.adhesionId,
    input.transaction ?? null,
  );
  if (!acceptance) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
      "No hay aceptación contractual vigente para esta adhesión.",
    );
  }
  if (
    acceptance.conditionsDigest.trim().toLowerCase() !== input.conditionsDigest.trim().toLowerCase()
  ) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
      "La aceptación contractual no coincide con las condiciones vigentes.",
    );
  }
  if (acceptance.termsVersion.trim() === "") {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
      "La aceptación contractual no es válida.",
    );
  }
  if (acceptance.termsVersion.trim() !== input.adhesionTermsVersion.trim()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_ACCEPTANCE_REQUIRED",
      "La versión de términos aceptada no coincide con la adhesión.",
    );
  }

  if (!input.commitmentStartedOn) {
    return unauthorized("ACCEPTANCE_REQUIRED");
  }
  if (input.contractPeriodStartOn < input.commitmentStartedOn) {
    return unauthorized("LATE_ACCEPTANCE_ADMINISTRATIVE_RESOLUTION");
  }
  const acceptanceOn = calendarDateInTimeZone(new Date(acceptance.acceptedAt), input.timeZone);
  if (acceptanceOn >= input.contractPeriodStartOn) {
    return unauthorized("LATE_ACCEPTANCE_ADMINISTRATIVE_RESOLUTION");
  }

  return authorized();
};

export const billingCommercialPromotionFinancialService = {
  async resolveAdhesionPeriodEconomics(input: {
    companyId: string;
    adhesionId: string;
    /** Civil period anchor (YYYY-MM-DD) in the promotion calendar, usually contract period start. */
    contractPeriodStartOn: string;
    transaction?: sql.Transaction | null;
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
      input.transaction ?? null,
    );
    if (!adhesion) {
      throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
    }
    assertSameCompany(adhesion.companyId, companyId);

    const conditions = parseStoredPromotionSnapshot(
      adhesion.conditionsSnapshot,
      adhesion.conditionsDigest,
    );
    const governingEnd = adhesionGoverningCalendarEnd({
      calendarEndsOn: adhesion.calendarEndsOn,
      cancelledAt: adhesion.cancelledAt,
      timeZone: conditions.calendar.timeZone,
      status: adhesion.status,
    });
    if (contractPeriodStartOn < adhesion.effectiveStartOn || contractPeriodStartOn > governingEnd) {
      return nonBillable({
        calendarDate: contractPeriodStartOn,
        stageKind: null,
        reasonCode: adhesion.status === "CANCELLED" ? "ADHESION_CANCELLED" : "AFTER_ADHESION_CALENDAR",
      });
    }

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

    const debtAuthorization = await assertPaidStageDebtAuthorization({
      companyId,
      adhesionId,
      adhesionStatus: adhesion.status,
      adhesionTermsVersion: adhesion.termsVersion,
      conditionsDigest: adhesion.conditionsDigest,
      contractPeriodStartOn,
      commitmentStartedOn: adhesion.commitmentStartedOn,
      timeZone: conditions.calendar.timeZone,
      transaction: input.transaction ?? null,
    });

    if (!debtAuthorization.debtAuthorized) {
      return paidStageEconomics({
        calendarDate: stageResolution.calendarDate,
        stageKind: stage.stageKind,
        contractAmount: conditions.referenceMonthlyAmount,
        contractCurrency: conditions.referenceCurrency,
        promotionId: adhesion.promotionId,
        adhesionId: adhesion.id,
        termsVersion: adhesion.termsVersion,
        conditionsDigest: adhesion.conditionsDigest,
        debtAuthorization,
      });
    }

    return paidStageEconomics({
      calendarDate: stageResolution.calendarDate,
      stageKind: stage.stageKind,
      contractAmount: conditions.referenceMonthlyAmount,
      contractCurrency: conditions.referenceCurrency,
      promotionId: adhesion.promotionId,
      adhesionId: adhesion.id,
      termsVersion: adhesion.termsVersion,
      conditionsDigest: adhesion.conditionsDigest,
      debtAuthorization,
    });
  },
};