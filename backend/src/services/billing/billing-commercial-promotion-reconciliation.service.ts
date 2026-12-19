/**
 * DIN-642 Fase 3 — internal adhesion lifecycle reconciler (not enabled for production cron).
 */
import { randomUUID } from "node:crypto";
import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { companyRepository } from "../../repositories/companies/company.repository";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { calendarDateInTimeZone } from "../../utils/billing/billing-commercial-promotion-calendar";
import { planAdhesionLifecycleReconciliation } from "../../utils/billing/billing-commercial-promotion-lifecycle";
import { derivePromotionAdhesionIdempotencyKey } from "../../utils/billing/billing-commercial-promotion-idempotency";
import {
  canonicalJson,
  parseStoredPromotionSnapshot,
} from "../../utils/billing/billing-commercial-promotion-snapshot";
import {
  normalizeUuid,
  assertPromotionCompanyOperatorAuthority,
} from "../../utils/billing/billing-commercial-promotion-policy";
import type { BillingCommercialPromotionAdhesionStatus } from "../../constants/billing-commercial-promotion";
import type { PromotionLifecycleReconciliationResult } from "../../types/billing-commercial-promotion-lifecycle";
import { billingCommercialPromotionService } from "./billing-commercial-promotion.service";

const reconciliationTransitionKey = (
  adhesionId: string,
  calendarDate: string,
  from: string,
  to: string,
): string =>
  derivePromotionAdhesionIdempotencyKey("lifecyc-tx", [adhesionId, calendarDate, from, to]);

const reconciliationAuditKey = (
  adhesionId: string,
  appliedSignatures: readonly string[],
): string =>
  derivePromotionAdhesionIdempotencyKey("lifecyc-audit", [adhesionId, ...appliedSignatures]);

const assertReconciliationActor = async (
  companyId: string,
  actorUserId: string,
): Promise<void> => {
  const exists = await billingCommercialPromotionRepository.userExists(actorUserId);
  if (!exists) {
    throw new AppError(404, "BILLING_PROMOTION_ACTOR_NOT_FOUND", "El usuario responsable no existe.");
  }
  const company = await companyRepository.findById(companyId);
  const membership = await userCompanyMembershipRepository.findMembership(actorUserId, companyId);
  assertPromotionCompanyOperatorAuthority({
    companyId,
    companyStatus: company?.status ?? null,
    membership,
  });
};

export const billingCommercialPromotionReconciliationService = {
  async reconcileAdhesion(input: {
    companyId: string;
    adhesionId: string;
    actorUserId: string;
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
      "Adhesión no válida.",
    );
    const actorUserId = normalizeUuid(
      input.actorUserId,
      "BILLING_PROMOTION_RECONCILIATION_ACTOR_REQUIRED",
      "La reconciliación requiere un usuario autorizado.",
    );
    await assertReconciliationActor(companyId, actorUserId);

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
            acceptedAt: new Date(acceptance.acceptedAt),
          }
        : null,
      adhesionTermsVersion: adhesion.termsVersion,
      adhesionConditionsDigest: adhesion.conditionsDigest,
      referenceNow,
    });

    const simulateFinalStatus = (): BillingCommercialPromotionAdhesionStatus => {
      let simulated = adhesion.status;
      for (const transition of plan.transitions) {
        simulated = transition.to;
      }
      return simulated;
    };

    const errors: string[] = [];

    if (dryRun) {
      return {
        adhesionId,
        calendarDate,
        dryRun: true,
        appliedTransitions: plan.transitions,
        finalStatus: simulateFinalStatus(),
        errors,
      };
    }

    const appliedTransitions: PromotionLifecycleReconciliationResult["appliedTransitions"] = [];
    let finalStatus = adhesion.status;
    const initialStatus = adhesion.status;

    for (const transition of plan.transitions) {
      try {
        const idempotencyKey = reconciliationTransitionKey(
          adhesionId,
          calendarDate,
          transition.from,
          transition.to,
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

    if (appliedTransitions.length > 0) {
      const signatures = appliedTransitions.map((row) => `${row.from}->${row.to}`);
      const summaryKey = reconciliationAuditKey(adhesionId, signatures);
      const pool = await getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        await billingCommercialPromotionAdhesionRepository.insertEvent(transaction, {
          id: randomUUID(),
          companyId,
          adhesionId,
          eventType: "LIFECYCLE_RECONCILED",
          fromStatus: initialStatus,
          toStatus: finalStatus,
          actorUserId,
          occurredAt: referenceNow,
          idempotencyKey: summaryKey,
          payloadJson: canonicalJson({
            calendarDate,
            planned: plan.transitions,
            applied: appliedTransitions,
          }),
        });
        await transaction.commit();
      } catch (error) {
        await transaction.rollback();
        throw error;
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
    actorUserId: string;
    referenceNow?: Date;
    dryRun?: boolean;
    limit?: number;
  }): Promise<PromotionLifecycleReconciliationResult[]> {
    const companyId = normalizeUuid(
      input.companyId,
      "BILLING_PROMOTION_INVALID_COMPANY",
      "Empresa inválida.",
    );
    await assertReconciliationActor(companyId, input.actorUserId);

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