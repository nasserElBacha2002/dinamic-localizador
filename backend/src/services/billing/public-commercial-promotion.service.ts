import { AppError } from "../../errors/app-error";
import { ARGENTINA_LAUNCH_2027_FIXTURE } from "./billing-commercial-promotion-argentina-2027.fixture";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { resolvePromotionPlanCommercialOffer } from "../../utils/billing/public-promotion-offer";
import type {
  PublicCommercialLaunchPromotionResponse,
  PublicCommercialLaunchPromotionView,
  PublicCommercialPromotionStageView,
} from "../../types/public-commercial-promotion";
import type { BillingCommercialPromotionStageInput } from "../../types/billing-commercial-promotion";
import {
  assertPromotionAdhesionEligible,
  buildAdhesionConditions,
  normalizeCancellationPolicySnapshot,
} from "../../utils/billing/billing-commercial-promotion-policy";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { assertPromotionConditionsAcceptable } from "../../utils/billing/billing-commercial-promotion-adhesion-integration";
import { parseStoredPromotionSnapshot } from "../../utils/billing/billing-commercial-promotion-snapshot";
import { buildOperationsRegistrationUrl } from "../../utils/public-operations-registration-url";

const PUBLIC_STAGE_SUMMARY: Record<string, (periodCount: number) => string> = {
  TRIAL_NO_COMMITMENT: () => "Mes 1: prueba gratuita sin compromiso.",
  BONIFIED: (n) =>
    `Meses siguientes (${n}): bonificación completa, con aceptación del compromiso comercial.`,
  PAID_COMMITMENT: (n) =>
    `${n} meses pagos con compromiso; liquidación en pesos según cotización FX vigente.`,
};

const summarizeStages = (
  stages: BillingCommercialPromotionStageInput[],
): PublicCommercialPromotionStageView[] =>
  stages.map((stage) => ({
    ...stage,
    summary:
      PUBLIC_STAGE_SUMMARY[stage.stageKind]?.(stage.periodCount) ??
      `Etapa ${stage.stageOrder}`,
  }));

const toPublicView = (input: {
  promotionCode: string;
  displayName: string;
  description: string | null;
  termsVersion: string;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  billingPlanId: string;
  adhesionOpensAt: string | null;
  adhesionClosesAt: string | null;
  cancellationPolicyJson: string | null;
  stages: BillingCommercialPromotionStageInput[];
}): PublicCommercialLaunchPromotionView => {
  const registrationEligible = (() => {
    if (!input.cancellationPolicyJson?.trim()) {
      return false;
    }
    try {
      return Boolean(
        normalizeCancellationPolicySnapshot(JSON.parse(input.cancellationPolicyJson) as unknown),
      );
    } catch {
      return false;
    }
  })();
  const query = new URLSearchParams({
    promotionCode: input.promotionCode,
  });
  return {
    promotionCode: input.promotionCode,
    displayName: input.displayName,
    description: input.description,
    termsVersion: input.termsVersion,
    referenceCurrency: input.referenceCurrency,
    referenceMonthlyAmount: input.referenceMonthlyAmount,
    billingPlanId: input.billingPlanId,
    adhesionOpensAt: input.adhesionOpensAt,
    adhesionClosesAt: input.adhesionClosesAt,
    settlementNote:
      "Precio de referencia en USD; los períodos pagos se liquidan en ARS con el mecanismo FX del producto. Pago por transferencia bancaria.",
    stages: summarizeStages(input.stages),
    registrationEligible,
    registrationPath: buildOperationsRegistrationUrl({ searchParams: query }),
  };
};

export const publicCommercialPromotionService = {
  /**
   * Returns the requested public launch promotion when enabled, active, and within the adhesion window.
   * When unavailable, { available: false } so the marketing site keeps its default commercial UX.
   */
  async getLaunchPromotion(input?: {
    promotionCode?: string;
    referenceNow?: Date;
  }): Promise<PublicCommercialLaunchPromotionResponse> {
    const referenceNow = input?.referenceNow ?? new Date();
    const code = (input?.promotionCode ?? ARGENTINA_LAUNCH_2027_FIXTURE.promotionCode).toUpperCase();

    const eligible = await billingCommercialPromotionRepository.listPublicWebsiteEligible(referenceNow);
    const match = eligible.find((row) => row.promotionCode === code);
    if (!match) {
      return { available: false, promotion: null };
    }

    const stages = await billingCommercialPromotionRepository.listStages(match.id);
    return {
      available: true,
      promotion: toPublicView({ ...match, stages }),
    };
  },

  async resolveForPublicRegistration(input: {
    promotionCode: string;
    referenceNow?: Date;
  }) {
    const referenceNow = input.referenceNow ?? new Date();
    const code = input.promotionCode.trim().toUpperCase();
    const launch = await publicCommercialPromotionService.getLaunchPromotion({
      promotionCode: code,
      referenceNow,
    });
    if (!launch.available || !launch.promotion?.registrationEligible) {
      throw new AppError(
        400,
        "PUBLIC_PROMOTION_UNAVAILABLE",
        "La promoción no está disponible para nuevas adhesiones.",
      );
    }
    const record = await billingCommercialPromotionRepository.findByCode(code);
    if (!record || record.status !== "ACTIVE" || !record.publicWebsiteEnabled) {
      throw new AppError(
        400,
        "PUBLIC_PROMOTION_UNAVAILABLE",
        "La promoción no está disponible para nuevas adhesiones.",
      );
    }
    const offer = await resolvePromotionPlanCommercialOffer({
      billingPlanId: record.billingPlanId,
      referenceCurrency: record.referenceCurrency,
      referenceMonthlyAmount: record.referenceMonthlyAmount,
      at: referenceNow,
    });
    return {
      promotionId: record.id,
      promotion: launch.promotion,
      offer,
    };
  },

  async assertAdhesionProvisionEligibleInTransaction(
    transaction: import("mssql").Transaction,
    input: {
      promotionId: string;
      billingPlanId: string;
      effectiveStartOn: string;
      referenceNow: Date;
      requirePublicWebsite?: boolean;
    },
  ): Promise<void> {
    const promotion = await billingCommercialPromotionRepository.findById(
      input.promotionId,
      transaction,
      false,
    );
    if (!promotion) {
      throw new AppError(
        400,
        "PUBLIC_PROMOTION_UNAVAILABLE",
        "La promoción no está disponible para nuevas adhesiones.",
      );
    }
    if (promotion.billingPlanId.toLowerCase() !== input.billingPlanId.toLowerCase()) {
      throw new AppError(
        409,
        "PUBLIC_PROMOTION_OFFER_MISMATCH",
        "La solicitud ya no coincide con la promoción configurada.",
      );
    }
    if (input.requirePublicWebsite && !promotion.publicWebsiteEnabled) {
      throw new AppError(
        400,
        "PUBLIC_PROMOTION_UNAVAILABLE",
        "La promoción no está disponible para nuevas adhesiones.",
      );
    }
    assertPromotionAdhesionEligible({
      status: promotion.status,
      adhesionOpensAt: promotion.adhesionOpensAt ? new Date(promotion.adhesionOpensAt) : null,
      adhesionClosesAt: promotion.adhesionClosesAt ? new Date(promotion.adhesionClosesAt) : null,
      referenceNow: input.referenceNow,
    });
    const plan = await billingPlanRepository.findById(promotion.billingPlanId, transaction);
    if (!plan?.isActive) {
      throw new AppError(
        400,
        "PUBLIC_PROMOTION_UNAVAILABLE",
        "La promoción no está disponible para nuevas adhesiones.",
      );
    }
    const stages = await billingCommercialPromotionRepository.listStages(promotion.id, transaction);
    const built = buildAdhesionConditions({
      promotionId: promotion.id,
      promotionCode: promotion.promotionCode,
      termsVersion: promotion.termsVersion,
      billingPlanId: promotion.billingPlanId,
      billingPlanCode: plan.planCode,
      referenceCurrency: promotion.referenceCurrency,
      referenceMonthlyAmount: promotion.referenceMonthlyAmount,
      stages,
      effectiveStartOn: input.effectiveStartOn,
      cancellationPolicy: promotion.cancellationPolicyJson
        ? (JSON.parse(promotion.cancellationPolicyJson) as unknown)
        : undefined,
    });
    const snapshot = parseStoredPromotionSnapshot(built.json, built.digest);
    assertPromotionConditionsAcceptable(snapshot);
  },
};