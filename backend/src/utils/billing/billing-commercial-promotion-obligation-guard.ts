import type sql from "mssql";
import type { BillingPeriod } from "../../constants/billing-catalog";
import { AppError } from "../../errors/app-error";
import { billingCommercialPromotionFinancialService } from "../../services/billing/billing-commercial-promotion-financial.service";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { parseStoredPromotionSnapshot } from "./billing-commercial-promotion-snapshot";
import { compareDecimal18_6 } from "./commercial-benefit-decimal";
import {
  adhesionGoverningCalendarEnd,
  contractPeriodOverlapsPromotionCalendar,
  contractPeriodCivilRange,
  stagesOverlappingCivilRange,
} from "./billing-commercial-promotion-obligation-period";

const ARGENTINA_PROMOTION_CALENDAR_TIMEZONE = "America/Argentina/Buenos_Aires";

export type PromotionFinancialObligationSettlementHint = {
  settlementCurrency: string;
  contractCurrency: string;
  referenceAmount: string;
};

export const resolvePromotionContractSettlementCurrency = (input: {
  contractCurrency: string;
  calendarTimeZone: string;
}): string => {
  const contract = input.contractCurrency.trim().toUpperCase();
  if (
    contract === "USD" &&
    input.calendarTimeZone.trim() === ARGENTINA_PROMOTION_CALENDAR_TIMEZONE
  ) {
    return "ARS";
  }
  return contract;
};

/**
 * Allows or blocks ordinary financial obligation generation when promotion adhesions govern the period.
 * When the period is an authorized paid promotion month, returns settlement hints (USD reference, ARS in Argentina).
 */
export const assertOrdinaryObligationAllowedForPromotion = async (input: {
  companyId: string;
  billingSubscriptionId: string;
  contractPeriodStart: Date;
  contractPeriodEnd: Date;
  termAgreedAmount?: string;
  termCurrency?: string;
  termBillingPeriod?: BillingPeriod;
  settlementCurrency?: string;
  transaction?: sql.Transaction;
}): Promise<PromotionFinancialObligationSettlementHint | null> => {
  const adhesions = await billingCommercialPromotionAdhesionRepository.listLinkedBySubscriptionId(
    input.companyId,
    input.billingSubscriptionId,
    input.transaction ?? null,
  );
  if (adhesions.length === 0) {
    return null;
  }

  const governingAdhesions = adhesions.filter((adhesion) => {
    const conditions = parseStoredPromotionSnapshot(
      adhesion.conditionsSnapshot,
      adhesion.conditionsDigest,
    );
    const periodRange = contractPeriodCivilRange({
      periodStart: input.contractPeriodStart,
      periodEnd: input.contractPeriodEnd,
      timeZone: conditions.calendar.timeZone,
    });
    const governingEnd = adhesionGoverningCalendarEnd({
      calendarEndsOn: adhesion.calendarEndsOn,
      cancelledAt: adhesion.cancelledAt,
      timeZone: conditions.calendar.timeZone,
      status: adhesion.status,
    });
    const terminal =
      adhesion.status === "CANCELLED" || adhesion.status === "COMPLETED";
    const governingInclusiveLastDay =
      terminal && adhesion.cancelledAt && governingEnd < adhesion.calendarEndsOn
        ? governingEnd
        : null;
    return contractPeriodOverlapsPromotionCalendar({
      periodStartOn: periodRange.startOn,
      periodEndOn: periodRange.endOn,
      calendarStartOn: adhesion.effectiveStartOn,
      calendarExclusiveEndOn: adhesion.calendarEndsOn,
      governingInclusiveLastDay,
    });
  });

  if (governingAdhesions.length === 0) {
    return null;
  }

  let paidAuthorizedForPeriod: Extract<
    Awaited<
      ReturnType<typeof billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics>
    >,
    { billable: true }
  > | null = null;
  let paidCalendarTimeZone: string | null = null;

  for (const adhesion of governingAdhesions) {
    const conditions = parseStoredPromotionSnapshot(
      adhesion.conditionsSnapshot,
      adhesion.conditionsDigest,
    );
    const periodRange = contractPeriodCivilRange({
      periodStart: input.contractPeriodStart,
      periodEnd: input.contractPeriodEnd,
      timeZone: conditions.calendar.timeZone,
    });
    const stages = await billingCommercialPromotionAdhesionRepository.listStages(
      input.companyId,
      adhesion.id,
      input.transaction ?? null,
    );
    const overlapping = stagesOverlappingCivilRange(
      stages,
      periodRange.startOn,
      periodRange.endOn,
    );
    if (overlapping.length === 0) {
      throw new AppError(
        500,
        "BILLING_PROMOTION_CALENDAR_GAP",
        "El calendario promocional tiene un hueco en el período solicitado.",
      );
    }
    if (
      overlapping.some(
        (stage) => stage.stageKind === "TRIAL_NO_COMMITMENT" || stage.stageKind === "BONIFIED",
      )
    ) {
      throw new AppError(
        409,
        "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
        "El período está cubierto por la promoción y no genera obligación ordinaria.",
      );
    }

    const economics = await billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics(
      {
        companyId: input.companyId,
        adhesionId: adhesion.id,
        contractPeriodStartOn: periodRange.startOn,
        transaction: input.transaction ?? null,
      },
    );

    if (!economics.billable) {
      if (overlapping.some((stage) => stage.stageKind === "PAID_COMMITMENT")) {
        throw new AppError(
          409,
          "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
          "La deuda promocional requiere aceptación contractual válida.",
        );
      }
      throw new AppError(
        409,
        "BILLING_FINANCIAL_PROMOTION_PERIOD_NOT_BILLABLE",
        "El período está cubierto por la promoción y no genera obligación ordinaria.",
      );
    }

    if (!economics.debtAuthorization.debtAuthorized) {
      throw new AppError(
        409,
        "BILLING_FINANCIAL_PROMOTION_DEBT_NOT_AUTHORIZED",
        "La deuda promocional requiere aceptación contractual válida.",
      );
    }

    if (economics.billable && economics.debtAuthorization.debtAuthorized) {
      if (paidAuthorizedForPeriod && paidAuthorizedForPeriod.adhesionId !== economics.adhesionId) {
        throw new AppError(
          409,
          "BILLING_PROMOTION_ADHESION_CONFLICT",
          "Más de una adhesión promocional gobierna el mismo período.",
        );
      }
      paidAuthorizedForPeriod = economics;
      paidCalendarTimeZone = conditions.calendar.timeZone;
    }
  }

  if (!paidAuthorizedForPeriod || !paidCalendarTimeZone) {
    return null;
  }

  const contractCurrency = paidAuthorizedForPeriod.contractCurrency?.trim().toUpperCase() ?? "";
  const referenceAmount = paidAuthorizedForPeriod.contractAmount ?? "";
  const settlementCurrency = resolvePromotionContractSettlementCurrency({
    contractCurrency,
    calendarTimeZone: paidCalendarTimeZone,
  });

  if (input.settlementCurrency != null) {
    const requested = input.settlementCurrency.trim().toUpperCase();
    if (requested !== settlementCurrency) {
      throw new AppError(
        409,
        "BILLING_FINANCIAL_PROMOTION_SETTLEMENT_MISMATCH",
        "La moneda de liquidación no coincide con la promoción vigente.",
      );
    }
  }

  if (
    contractCurrency === "USD" &&
    settlementCurrency === "ARS" &&
    input.settlementCurrency?.trim().toUpperCase() === "USD"
  ) {
    throw new AppError(
      409,
      "BILLING_FINANCIAL_PROMOTION_SETTLEMENT_ARS_REQUIRED",
      "Las obligaciones de la promoción Argentina se liquidan en ARS según cotización autorizada.",
    );
  }

  if (input.termAgreedAmount != null && input.termCurrency != null && referenceAmount) {
    if (input.termCurrency.toUpperCase() !== contractCurrency) {
      throw new AppError(
        409,
        "BILLING_FINANCIAL_PROMOTION_CONTRACT_MISMATCH",
        "La moneda del término no coincide con el snapshot promocional aceptado.",
      );
    }
    if (compareDecimal18_6(input.termAgreedAmount, referenceAmount) !== 0) {
      throw new AppError(
        409,
        "BILLING_FINANCIAL_PROMOTION_CONTRACT_MISMATCH",
        "El importe del término no coincide con el snapshot promocional aceptado.",
      );
    }
    if (input.termBillingPeriod != null && input.termBillingPeriod !== "MONTHLY") {
      throw new AppError(
        409,
        "BILLING_FINANCIAL_PROMOTION_CONTRACT_MISMATCH",
        "La periodicidad del término no coincide con el compromiso promocional mensual.",
      );
    }
  }

  return {
    settlementCurrency,
    contractCurrency,
    referenceAmount,
  };
};