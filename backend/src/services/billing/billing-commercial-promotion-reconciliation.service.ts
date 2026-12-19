/**
 * DIN-642 Fase 3 — internal adhesion lifecycle reconciler (not enabled for production cron).
 */
import { AppError } from "../../errors/app-error";
import { BILLING_PROMOTION_LIFECYCLE_SYSTEM_ACTOR_ID } from "../../constants/billing-commercial-promotion";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { calendarDateInTimeZone } from "../../utils/billing/billing-commercial-promotion-calendar";
import { planAdhesionLifecycleReconciliation } from "../../utils/billing/billing-commercial-promotion-lifecycle";
import { parseStoredPromotionSnapshot } from "../../utils/billing/billing-commercial-promotion-snapshot";
import { normalizeUuid, assertIdempotencyKey } from "../../utils/billing/billing-commercial-promotion-policy";
import type { PromotionLifecycleReconciliationResult } from "../../types/billing-commercial-promotion-lifecycle";
import { billingCommercialPromotionService } from "./billing-commercial-promotion.service";

const reconciliationTransitionKey = (
  adhesionId: string,
  calendarDate: string,
  from: string,
  to: string,
): string => `lifecycle:${adhesionId}:${calendarDate}:${from}->${to}`;

export const billingCommercialPromotionReconciliationService = {
  async reconcileAdhesion(input: {
    companyId: string;
    adhesionId: string;
    actorUserId?: string;
    referenceNow?: Date;
    dryRun?: boolean;
  }): Promise<PromotionLifecycleReconciliationResult> {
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
    const actorUserId = input.actorUserId?.trim() || BILLING_PROMOTION_LIFECYCLE_SYSTEM_ACTOR_ID;
    const referenceNow = input.referenceNow ?? new Date();
    const dryRun = input.dryRun === true;

    const adhesion = await billingCommercialPromotionAdhesionRepository.findById(companyId, adhesionId);
    if (!adhesion) {
      throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
    }

    const stages = await billingCommercialPromotionAdhesionRepository.listStages(companyId, adhesionId);
    const acceptance = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
      companyId,
      adhesionId,
    );
    const conditions = parseStoredPromotionSnapshot(
      adhesion.conditionsSnapshot,
      adhesion.conditionsDigest,
    );
    const calendarDate = calendarDateInTimeZone(referenceNow, conditions.calendar.timeZone);
    const plan = planAdhesionLifecycleReconciliation({
      currentStatus: adhesion.status,
      acceptanceResumeStatus: adhesion.acceptanceResumeStatus,
      stages,
      calendar: conditions.calendar,
      calendarDate,
      acceptance: acceptance
        ? {
            termsVersion: acceptance.termsVersion,
            conditionsDigest: acceptance.conditionsDigest,
          }
        : null,
      adhesionTermsVersion: adhesion.termsVersion,
      adhesionConditionsDigest: adhesion.conditionsDigest,
    });

    const appliedTransitions: PromotionLifecycleReconciliationResult["appliedTransitions"] = [];
    const errors: string[] = [];
    let finalStatus = adhesion.status;

    if (dryRun) {
      return {
        adhesionId,
        calendarDate,
        dryRun: true,
        appliedTransitions: plan.transitions,
        finalStatus: plan.transitions.length
          ? plan.transitions[plan.transitions.length - 1]!.to
          : adhesion.status,
        errors,
      };
    }

    for (const transition of plan.transitions) {
      try {
        const idempotencyKey = assertIdempotencyKey(
          reconciliationTransitionKey(adhesionId, calendarDate, transition.from, transition.to),
        );
        const result = await billingCommercialPromotionService.transitionAdhesion({
          companyId,
          adhesionId,
          toStatus: transition.to,
          actorUserId,
          idempotencyKey,
          referenceNow,
        });
        appliedTransitions.push(transition);
        finalStatus = result.record.adhesion.status;
      } catch (error) {
        const message = error instanceof AppError ? error.message : "Error inesperado en reconciliación.";
        errors.push(message);
        break;
      }
    }

    return {
      adhesionId,
      calendarDate,
      dryRun: false,
      appliedTransitions,
      finalStatus,
      errors,
    };
  },

  async reconcileCompany(input: {
    companyId: string;
    actorUserId?: string;
    referenceNow?: Date;
    dryRun?: boolean;
    limit?: number;
  }): Promise<PromotionLifecycleReconciliationResult[]> {
    const companyId = normalizeUuid(
      input.companyId,
      "BILLING_PROMOTION_INVALID_COMPANY",
      "Empresa inválida.",
    );
    const rows = await billingCommercialPromotionAdhesionRepository.listNonTerminalByCompany(
      companyId,
      input.limit ?? 50,
    );
    const results: PromotionLifecycleReconciliationResult[] = [];
    for (const row of rows) {
      try {
        results.push(
          await this.reconcileAdhesion({
            companyId,
            adhesionId: row.id,
            actorUserId: input.actorUserId,
            referenceNow: input.referenceNow,
            dryRun: input.dryRun,
          }),
        );
      } catch (error) {
        const message = error instanceof AppError ? error.message : "Error inesperado en reconciliación.";
        results.push({
          adhesionId: row.id,
          calendarDate: "",
          dryRun: input.dryRun === true,
          appliedTransitions: [],
          finalStatus: row.status,
          errors: [message],
        });
      }
    }
    return results;
  },
};