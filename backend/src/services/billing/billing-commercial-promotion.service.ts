import { randomUUID } from "node:crypto";
import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { companyRepository } from "../../repositories/companies/company.repository";
import { userCompanyMembershipRepository } from "../../repositories/companies/user-company-membership.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import {
  BILLING_COMMERCIAL_PROMOTION_ADHESION_STATUSES,
  BILLING_COMMERCIAL_PROMOTION_TIMEZONE,
  type BillingCommercialPromotionAdhesionStatus,
  type BillingCommercialPromotionStatus,
} from "../../constants/billing-commercial-promotion";
import type { PromotionCancellationPenaltyAssessment } from "../../types/billing-commercial-promotion-lifecycle";
import type {
  BillingCommercialPromotionAcceptanceRecord,
  BillingCommercialPromotionAdhesionEventRecord,
  BillingCommercialPromotionAdhesionRecord,
  BillingCommercialPromotionAdhesionView,
  BillingCommercialPromotionConditionsSnapshot,
  BillingCommercialPromotionDetails,
  BillingCommercialPromotionEventRecord,
  BillingCommercialPromotionMutationResult,
  BillingCommercialPromotionStageInput,
} from "../../types/billing-commercial-promotion";
import {
  calendarDateInTimeZone,
  formatCivilDate,
  parseCivilDate,
  resolvePromotionStage,
} from "../../utils/billing/billing-commercial-promotion-calendar";
import { derivePromotionAdhesionIdempotencyKey } from "../../utils/billing/billing-commercial-promotion-idempotency";
import { assertPromotionAdhesionOperator } from "../../utils/billing/billing-commercial-promotion-operator";
import {
  assessCancellationPenalty,
  resolveCancellationPolicyFromSnapshot,
} from "../../utils/billing/billing-commercial-promotion-cancellation-penalty";
import {
  assertPromotionAdhesionSubscriptionLink,
  assertPromotionConditionsAcceptable,
} from "../../utils/billing/billing-commercial-promotion-adhesion-integration";
import { compareDecimal18_6 } from "../../utils/billing/commercial-benefit-decimal";
import {
  classifyCancellationPhase,
  firstCommitmentStageStartOn,
  resolveEffectiveCommitmentStartedOn,
} from "../../utils/billing/billing-commercial-promotion-lifecycle";
import {
  assertAdhesionCancellation,
  assertAdhesionEventReplay,
  assertAdhesionTransition,
  assertContractualAcceptanceAuthority,
  assertPlanActiveForNewAdhesion,
  assertIdempotencyKey,
  assertPersistedCalendarMatches,
  assertPromotionAdhesionEligible,
  assertPromotionMutableDraft,
  assertPromotionTransition,
  assertSameCompany,
  buildAdhesionConditions,
  normalizePromotionCode,
  normalizePromotionDraft,
  normalizeUuid,
  promotionEventTypeFor,
  resolveAcceptance,
  resolveAdhesionCreate,
} from "../../utils/billing/billing-commercial-promotion-policy";
import {
  canonicalJson,
  digestPromotionSnapshot,
  parseStoredPromotionSnapshot,
} from "../../utils/billing/billing-commercial-promotion-snapshot";
import {
  assertCancellationRequestReplayPayload,
  parseCancellationRequestEventPayload,
} from "../../utils/billing/billing-commercial-promotion-cancellation-replay";
import { acquireCompanyBillingAndPromotionLocks } from "../../utils/billing/billing-commercial-mutation-locks";
import {
  acquireTransactionAppLock,
  billingCommercialPromotionCodeLockResource,
  billingCommercialPromotionCompanyLockResource,
  billingCommercialPromotionLockResource,
} from "../../utils/sql-app-lock";
import { isDuplicateKeyError } from "../../utils/sql-server-errors";

const sqlErrorNumber = (error: unknown): number | undefined => {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const candidate = error as { number?: number; originalError?: { number?: number } };
  return candidate.number ?? candidate.originalError?.number;
};

const mapPromotionPersistenceError = (error: unknown): never => {
  if (error instanceof AppError) {
    throw error;
  }
  if (isDuplicateKeyError(error)) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
      "La operación entra en conflicto con una promoción o adhesión existente.",
    );
  }
  if (sqlErrorNumber(error) === 50197) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_PERSISTENCE_GUARD",
      "La operación viola la integridad de la promoción.",
    );
  }
  throw error;
};

export const billingCommercialPromotionRuntime = {
  async withTransaction<T>(work: (transaction: sql.Transaction) => Promise<T>): Promise<T> {
    const transaction = new sql.Transaction(getPool());
    await transaction.begin();
    try {
      const result = await work(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // Keep the original error.
      }
      throw error;
    }
  },

  async lock(transaction: sql.Transaction, resource: string): Promise<void> {
    await acquireTransactionAppLock(transaction, {
      resource,
      timeoutError: new AppError(
        409,
        "BILLING_PROMOTION_LOCK_TIMEOUT",
        "No se pudo bloquear la operación comercial. Reintentá.",
      ),
    });
  },
};

const run = async <T>(work: (transaction: sql.Transaction) => Promise<T>): Promise<T> => {
  try {
    return await billingCommercialPromotionRuntime.withTransaction(work);
  } catch (error) {
    throw mapPromotionPersistenceError(error);
  }
};

const actorId = (value: string): string =>
  normalizeUuid(value, "BILLING_PROMOTION_INVALID_ID", "El usuario responsable es inválido.");

const promotionIdOf = (value: string): string =>
  normalizeUuid(value, "BILLING_PROMOTION_INVALID_ID", "La promoción es inválida.");

const companyIdOf = (value: string): string =>
  normalizeUuid(value, "BILLING_PROMOTION_INVALID_ID", "La empresa es inválida.");

const adhesionIdOf = (value: string): string =>
  normalizeUuid(value, "BILLING_PROMOTION_INVALID_ID", "La adhesión es inválida.");

const requireUser = async (userId: string, transaction: sql.Transaction): Promise<void> => {
  const exists = await billingCommercialPromotionRepository.userExists(userId, transaction);
  if (!exists) {
    throw new AppError(404, "BILLING_PROMOTION_ACTOR_NOT_FOUND", "El usuario responsable no existe.");
  }
};

const requirePlan = async (planId: string, transaction: sql.Transaction) => {
  const plan = await billingPlanRepository.findByIdInTransaction(transaction, planId);
  if (!plan) {
    throw new AppError(404, "BILLING_PROMOTION_PLAN_NOT_FOUND", "El plan comercial no existe.");
  }
  return plan;
};

const requireCompany = async (companyId: string, transaction: sql.Transaction): Promise<void> => {
  const company = await companyRepository.findById(companyId, transaction);
  if (!company) {
    throw new AppError(404, "BILLING_PROMOTION_COMPANY_NOT_FOUND", "La empresa no existe.");
  }
};

const promotionDetails = async (
  promotionId: string,
  transaction?: sql.Transaction | null,
): Promise<BillingCommercialPromotionDetails | null> => {
  const record = await billingCommercialPromotionRepository.findById(promotionId, transaction);
  if (!record) {
    return null;
  }
  const stages = await billingCommercialPromotionRepository.listStages(promotionId, transaction);
  return { ...record, stages };
};

const instantOrNull = (value: string | null): Date | null => (value ? new Date(value) : null);

const assertAdhesionStatus = (value: string): BillingCommercialPromotionAdhesionStatus => {
  if (
    !BILLING_COMMERCIAL_PROMOTION_ADHESION_STATUSES.includes(
      value as BillingCommercialPromotionAdhesionStatus,
    )
  ) {
    throw new AppError(
      400,
      "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
      "El estado de adhesión es inválido.",
    );
  }
  return value as BillingCommercialPromotionAdhesionStatus;
};

const adhesionView = async (
  adhesion: BillingCommercialPromotionAdhesionRecord,
  companyId: string,
  referenceNow: Date,
  transaction?: sql.Transaction | null,
): Promise<BillingCommercialPromotionAdhesionView> => {
  assertSameCompany(adhesion.companyId, companyId);
  const stages = await billingCommercialPromotionAdhesionRepository.listStages(
    adhesion.companyId,
    adhesion.id,
    transaction,
  );
  const acceptance = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
    adhesion.companyId,
    adhesion.id,
    transaction,
  );
  const conditions = parseStoredPromotionSnapshot(adhesion.conditionsSnapshot, adhesion.conditionsDigest);
  assertPersistedCalendarMatches(conditions, stages);
  const stageOnReferenceDate = resolvePromotionStage({
    calendar: conditions.calendar,
    instant: referenceNow,
  });
  return {
    adhesion,
    stages,
    acceptance,
    conditions,
    referenceNow: referenceNow.toISOString(),
    calendarDate: stageOnReferenceDate.calendarDate,
    stageOnReferenceDate: {
      position: stageOnReferenceDate.position,
      stage: stageOnReferenceDate.stage,
    },
  };
};

const loadAdhesionForUpdate = async (
  transaction: sql.Transaction,
  companyId: string,
  adhesionId: string,
): Promise<BillingCommercialPromotionAdhesionRecord> => {
  const peeked = await billingCommercialPromotionAdhesionRepository.findById(companyId, adhesionId);
  if (!peeked) {
    throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
  }
  assertSameCompany(peeked.companyId, companyId);
  await acquireCompanyBillingAndPromotionLocks(transaction, {
    companyId,
    promotionId: peeked.promotionId,
    timeoutError: new AppError(
      409,
      "BILLING_PROMOTION_LOCK_TIMEOUT",
      "No se pudo bloquear la operación comercial. Reintentá.",
    ),
  });
  const adhesion = await billingCommercialPromotionAdhesionRepository.findById(
    companyId,
    adhesionId,
    transaction,
    true,
  );
  if (!adhesion) {
    throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
  }
  return adhesion;
};

const transitionPromotion = async (input: {
  promotionId: string;
  actorUserId: string;
  operation: "publish" | "pause" | "resume" | "expire" | "archive";
  target: BillingCommercialPromotionStatus;
  referenceNow?: Date;
}): Promise<BillingCommercialPromotionMutationResult<BillingCommercialPromotionDetails>> => {
  const promotionId = promotionIdOf(input.promotionId);
  const actor = actorId(input.actorUserId);
  const referenceNow = input.referenceNow ?? new Date();
  return run(async (transaction) => {
    await billingCommercialPromotionRuntime.lock(
      transaction,
      billingCommercialPromotionLockResource(promotionId),
    );
    await requireUser(actor, transaction);
    const current = await billingCommercialPromotionRepository.findById(promotionId, transaction, true);
    if (!current) {
      throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
    }
    const stages = await billingCommercialPromotionRepository.listStages(promotionId, transaction);
    const decision = assertPromotionTransition({
      operation: input.operation,
      current: current.status,
      target: input.target,
      adhesionClosesAt: instantOrNull(current.adhesionClosesAt),
      referenceNow,
      stageCount: stages.length,
    });
    if (!decision.changed) {
      return { record: { ...current, stages }, idempotentReplay: true };
    }
    const updated = await billingCommercialPromotionRepository.updateStatus(transaction, {
      id: promotionId,
      fromStatus: current.status,
      toStatus: input.target,
      updatedAt: referenceNow,
    });
    if (!updated) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_INVALID_TRANSITION",
        "La promoción cambió de estado durante la operación.",
      );
    }
    await billingCommercialPromotionRepository.insertEvent(transaction, {
      id: randomUUID(),
      promotionId,
      eventType: promotionEventTypeFor(current.status, input.target),
      fromStatus: current.status,
      toStatus: input.target,
      actorUserId: actor,
      occurredAt: referenceNow,
      payloadJson: null,
    });
    const details = await promotionDetails(promotionId, transaction);
    if (!details) {
      throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
    }
    return { record: details, idempotentReplay: false };
  });
};

export const billingCommercialPromotionService = {
  async createPromotion(input: {
    promotionCode: string;
    displayName: string;
    description?: string | null;
    adhesionOpensAt?: Date | string | null;
    adhesionClosesAt?: Date | string | null;
    billingPlanId: string;
    referenceCurrency: string;
    referenceMonthlyAmount: string;
    termsVersion: string;
    stages: readonly BillingCommercialPromotionStageInput[];
    cancellationPolicy?: unknown;
    actorUserId: string;
    referenceNow?: Date;
  }): Promise<BillingCommercialPromotionDetails> {
    const draft = normalizePromotionDraft(input);
    const actor = actorId(input.actorUserId);
    const occurredAt = input.referenceNow ?? new Date();
    const promotionId = randomUUID();
    return run(async (transaction) => {
      await billingCommercialPromotionRuntime.lock(
        transaction,
        billingCommercialPromotionCodeLockResource(draft.promotionCode),
      );
      await requireUser(actor, transaction);
      await requirePlan(draft.billingPlanId, transaction);
      const existing = await billingCommercialPromotionRepository.findByCode(
        draft.promotionCode,
        transaction,
        true,
      );
      if (existing) {
        throw new AppError(409, "BILLING_PROMOTION_CODE_EXISTS", "El código de promoción ya existe.");
      }
      await billingCommercialPromotionRepository.insert(transaction, {
        id: promotionId,
        promotionCode: draft.promotionCode,
        displayName: draft.displayName,
        description: draft.description,
        adhesionOpensAt: draft.adhesionOpensAt,
        adhesionClosesAt: draft.adhesionClosesAt,
        billingPlanId: draft.billingPlanId,
        referenceCurrency: draft.referenceCurrency,
        referenceMonthlyAmount: draft.referenceMonthlyAmount,
        termsVersion: draft.termsVersion,
        cancellationPolicyJson: draft.cancellationPolicyJson,
        createdByUserId: actor,
        occurredAt,
      });
      await billingCommercialPromotionRepository.replaceStages(transaction, promotionId, draft.stages);
      await billingCommercialPromotionRepository.insertEvent(transaction, {
        id: randomUUID(),
        promotionId,
        eventType: "CREATED",
        fromStatus: null,
        toStatus: "DRAFT",
        actorUserId: actor,
        occurredAt,
        payloadJson: canonicalJson({ promotionCode: draft.promotionCode }),
      });
      const created = await promotionDetails(promotionId, transaction);
      if (!created) {
        throw new AppError(500, "BILLING_PROMOTION_NOT_FOUND", "No se pudo leer la promoción creada.");
      }
      return created;
    });
  },

  async updateDraft(input: {
    promotionId: string;
    displayName: string;
    description?: string | null;
    adhesionOpensAt?: Date | string | null;
    adhesionClosesAt?: Date | string | null;
    billingPlanId: string;
    referenceCurrency: string;
    referenceMonthlyAmount: string;
    termsVersion: string;
    stages: readonly BillingCommercialPromotionStageInput[];
    cancellationPolicy?: unknown;
    actorUserId: string;
    referenceNow?: Date;
  }): Promise<BillingCommercialPromotionDetails> {
    const promotionId = promotionIdOf(input.promotionId);
    const actor = actorId(input.actorUserId);
    const occurredAt = input.referenceNow ?? new Date();
    return run(async (transaction) => {
      await billingCommercialPromotionRuntime.lock(
        transaction,
        billingCommercialPromotionLockResource(promotionId),
      );
      await requireUser(actor, transaction);
      const current = await billingCommercialPromotionRepository.findById(promotionId, transaction, true);
      if (!current) {
        throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
      }
      const adhesionCount = await billingCommercialPromotionRepository.countAdhesions(
        promotionId,
        transaction,
      );
      assertPromotionMutableDraft(current.status, adhesionCount);
      const draft = normalizePromotionDraft({ ...input, promotionCode: current.promotionCode });
      await requirePlan(draft.billingPlanId, transaction);
      const updated = await billingCommercialPromotionRepository.updateDraft(transaction, {
        id: promotionId,
        displayName: draft.displayName,
        description: draft.description,
        adhesionOpensAt: draft.adhesionOpensAt,
        adhesionClosesAt: draft.adhesionClosesAt,
        billingPlanId: draft.billingPlanId,
        referenceCurrency: draft.referenceCurrency,
        referenceMonthlyAmount: draft.referenceMonthlyAmount,
        termsVersion: draft.termsVersion,
        cancellationPolicyJson: draft.cancellationPolicyJson,
        updatedAt: occurredAt,
      });
      if (!updated) {
        throw new AppError(409, "BILLING_PROMOTION_NOT_DRAFT", "La promoción ya no es un borrador.");
      }
      await billingCommercialPromotionRepository.replaceStages(transaction, promotionId, draft.stages);
      await billingCommercialPromotionRepository.insertEvent(transaction, {
        id: randomUUID(),
        promotionId,
        eventType: "DRAFT_UPDATED",
        fromStatus: "DRAFT",
        toStatus: "DRAFT",
        actorUserId: actor,
        occurredAt,
        payloadJson: null,
      });
      const details = await promotionDetails(promotionId, transaction);
      if (!details) {
        throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
      }
      return details;
    });
  },

  async getPromotion(promotionId: string): Promise<BillingCommercialPromotionDetails> {
    const details = await promotionDetails(promotionIdOf(promotionId));
    if (!details) {
      throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
    }
    return details;
  },

  async getPromotionByCode(promotionCode: string): Promise<BillingCommercialPromotionDetails> {
    const code = normalizePromotionCode(promotionCode);
    const record = await billingCommercialPromotionRepository.findByCode(code);
    if (!record) {
      throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
    }
    const stages = await billingCommercialPromotionRepository.listStages(record.id);
    return { ...record, stages };
  },

  async listEligiblePromotions(referenceNow?: Date): Promise<BillingCommercialPromotionDetails[]> {
    const records = await billingCommercialPromotionRepository.listEligible(referenceNow ?? new Date());
    const details: BillingCommercialPromotionDetails[] = [];
    for (const record of records) {
      const stages = await billingCommercialPromotionRepository.listStages(record.id);
      details.push({ ...record, stages });
    }
    return details;
  },

  async listPromotionEvents(promotionId: string): Promise<BillingCommercialPromotionEventRecord[]> {
    const id = promotionIdOf(promotionId);
    const promotion = await billingCommercialPromotionRepository.findById(id);
    if (!promotion) {
      throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
    }
    return billingCommercialPromotionRepository.listEvents(id);
  },

  publishPromotion: (input: {
    promotionId: string;
    actorUserId: string;
    referenceNow?: Date;
  }) => transitionPromotion({ ...input, operation: "publish", target: "ACTIVE" }),

  async setPublicWebsiteEnabled(input: {
    promotionId: string;
    enabled: boolean;
    actorUserId: string;
    referenceNow?: Date;
  }): Promise<BillingCommercialPromotionDetails> {
    const promotionId = promotionIdOf(input.promotionId);
    const actor = actorId(input.actorUserId);
    const referenceNow = input.referenceNow ?? new Date();
    return run(async (transaction) => {
      await billingCommercialPromotionRuntime.lock(
        transaction,
        billingCommercialPromotionLockResource(promotionId),
      );
      await requireUser(actor, transaction);
      const promotion = await billingCommercialPromotionRepository.findById(
        promotionId,
        transaction,
        true,
      );
      if (!promotion) {
        throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
      }
      if (promotion.status !== "ACTIVE" && promotion.status !== "PAUSED") {
        throw new AppError(
          409,
          "BILLING_PROMOTION_PUBLIC_WEBSITE_NOT_ALLOWED",
          "Solo promociones activas o pausadas pueden publicarse en el sitio web.",
        );
      }
      if (input.enabled) {
        const stages = await billingCommercialPromotionRepository.listStages(promotionId, transaction);
        const plan = await requirePlan(promotion.billingPlanId, transaction);
        const built = buildAdhesionConditions({
          promotionId: promotion.id,
          promotionCode: promotion.promotionCode,
          termsVersion: promotion.termsVersion,
          billingPlanId: promotion.billingPlanId,
          billingPlanCode: plan.planCode,
          referenceCurrency: promotion.referenceCurrency,
          referenceMonthlyAmount: promotion.referenceMonthlyAmount,
          stages,
          effectiveStartOn: (() => {
            const civil = calendarDateInTimeZone(referenceNow, BILLING_COMMERCIAL_PROMOTION_TIMEZONE);
            return `${civil.slice(0, 7)}-01`;
          })(),
          cancellationPolicy: promotion.cancellationPolicyJson
            ? (JSON.parse(promotion.cancellationPolicyJson) as unknown)
            : undefined,
        });
        const snapshot = parseStoredPromotionSnapshot(built.json, built.digest);
        assertPromotionConditionsAcceptable(snapshot);
      }
      const updated = await billingCommercialPromotionRepository.updatePublicWebsiteEnabled(
        transaction,
        {
          id: promotionId,
          enabled: input.enabled,
          updatedAt: referenceNow,
        },
      );
      if (!updated) {
        throw new AppError(
          409,
          "BILLING_PROMOTION_PUBLIC_WEBSITE_NOT_ALLOWED",
          "No se pudo actualizar la publicación web de la promoción.",
        );
      }
      await billingCommercialPromotionRepository.insertEvent(transaction, {
        id: randomUUID(),
        promotionId,
        eventType: "DRAFT_UPDATED",
        fromStatus: promotion.status,
        toStatus: promotion.status,
        actorUserId: actor,
        occurredAt: referenceNow,
        payloadJson: canonicalJson({
          auditKind: "PUBLIC_WEBSITE",
          publicWebsiteEnabled: input.enabled,
        }),
      });
      const refreshed = await promotionDetails(promotionId, transaction);
      if (!refreshed) {
        throw new AppError(500, "BILLING_PROMOTION_NOT_FOUND", "No se pudo leer la promoción.");
      }
      return refreshed;
    });
  },

  pausePromotion: (input: {
    promotionId: string;
    actorUserId: string;
    referenceNow?: Date;
  }) => transitionPromotion({ ...input, operation: "pause", target: "PAUSED" }),

  resumePromotion: (input: {
    promotionId: string;
    actorUserId: string;
    referenceNow?: Date;
  }) => transitionPromotion({ ...input, operation: "resume", target: "ACTIVE" }),

  expirePromotion: (input: {
    promotionId: string;
    actorUserId: string;
    referenceNow?: Date;
  }) => transitionPromotion({ ...input, operation: "expire", target: "EXPIRED" }),

  archivePromotion: (input: {
    promotionId: string;
    actorUserId: string;
    referenceNow?: Date;
  }) => transitionPromotion({ ...input, operation: "archive", target: "ARCHIVED" }),

  async createAdhesion(input: {
    companyId: string;
    promotionId: string;
    billingSubscriptionId: string;
    effectiveStartOn: string;
    registeredAt?: Date;
    actorUserId: string;
    idempotencyKey: string;
    referenceNow?: Date;
    enlistedTransaction?: sql.Transaction;
    requirePublicWebsite?: boolean;
  }): Promise<BillingCommercialPromotionMutationResult<BillingCommercialPromotionAdhesionView>> {
    const companyId = companyIdOf(input.companyId);
    const promotionId = promotionIdOf(input.promotionId);
    const actor = actorId(input.actorUserId);
    const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
    const effectiveStartOn = formatCivilDate(parseCivilDate(input.effectiveStartOn));
    const referenceNow = input.referenceNow ?? new Date();
    const registeredAt = input.registeredAt ?? referenceNow;
    if (Number.isNaN(registeredAt.getTime())) {
      throw new AppError(400, "BILLING_PROMOTION_INVALID_REFERENCE", "La fecha de registro es inválida.");
    }
    const execute = async (
      transaction: sql.Transaction,
    ): Promise<BillingCommercialPromotionMutationResult<BillingCommercialPromotionAdhesionView>> => {
      await acquireCompanyBillingAndPromotionLocks(transaction, {
        companyId,
        promotionId,
        timeoutError: new AppError(
          409,
          "BILLING_PROMOTION_LOCK_TIMEOUT",
          "No se pudo bloquear la operación comercial. Reintentá.",
        ),
      });
      const existingByKey = await billingCommercialPromotionAdhesionRepository.findByIdempotencyKey(
        companyId,
        idempotencyKey,
        transaction,
        true,
      );
      const existingForPromotion =
        await billingCommercialPromotionAdhesionRepository.findByCompanyPromotion(
          companyId,
          promotionId,
          transaction,
          true,
        );
      const decision = resolveAdhesionCreate({
        existingByKey: existingByKey
          ? {
              companyId: existingByKey.companyId,
              promotionId: existingByKey.promotionId,
              billingSubscriptionId: existingByKey.billingSubscriptionId,
              effectiveStartOn: existingByKey.effectiveStartOn,
              createdByUserId: existingByKey.createdByUserId,
            }
          : null,
        existingForPromotion,
        companyId,
        promotionId,
        billingSubscriptionId: input.billingSubscriptionId,
        effectiveStartOn,
        actorUserId: actor,
      });
      if (decision === "replay" && existingByKey) {
        return {
          record: await adhesionView(existingByKey, companyId, referenceNow, transaction),
          idempotentReplay: true,
        };
      }
      await requireUser(actor, transaction);
      await requireCompany(companyId, transaction);
      const promotion = await billingCommercialPromotionRepository.findById(promotionId, transaction, true);
      if (!promotion) {
        throw new AppError(404, "BILLING_PROMOTION_NOT_FOUND", "Promoción no encontrada.");
      }
      if (input.requirePublicWebsite && !promotion.publicWebsiteEnabled) {
        throw new AppError(
          400,
          "PUBLIC_PROMOTION_UNAVAILABLE",
          "La promoción no está disponible para nuevas adhesiones.",
        );
      }
      const stages = await billingCommercialPromotionRepository.listStages(promotionId, transaction);
      assertPromotionAdhesionEligible({
        status: promotion.status,
        adhesionOpensAt: instantOrNull(promotion.adhesionOpensAt),
        adhesionClosesAt: instantOrNull(promotion.adhesionClosesAt),
        referenceNow,
      });
      const plan = await requirePlan(promotion.billingPlanId, transaction);
      assertPlanActiveForNewAdhesion(plan.isActive);
      const built = buildAdhesionConditions({
        promotionId: promotion.id,
        promotionCode: promotion.promotionCode,
        termsVersion: promotion.termsVersion,
        billingPlanId: promotion.billingPlanId,
        billingPlanCode: plan.planCode,
        referenceCurrency: promotion.referenceCurrency,
        referenceMonthlyAmount: promotion.referenceMonthlyAmount,
        stages,
        effectiveStartOn,
        cancellationPolicy: promotion.cancellationPolicyJson
          ? (JSON.parse(promotion.cancellationPolicyJson) as unknown)
          : undefined,
      });
      await assertPromotionAdhesionSubscriptionLink({
        companyId,
        billingSubscriptionId: input.billingSubscriptionId,
        promotionBillingPlanId: promotion.billingPlanId,
        calendarStartOn: built.calendar.effectiveStartOn,
        calendarEndsOn: built.calendar.calendarEndsOn,
        referenceCivilDate: built.calendar.effectiveStartOn,
        calendarStages: built.calendar.stages,
        transaction,
      });
      const adhesionId = randomUUID();
      await billingCommercialPromotionAdhesionRepository.insert(transaction, {
        adhesion: {
          id: adhesionId,
          companyId,
          billingSubscriptionId: input.billingSubscriptionId,
          promotionId,
          termsVersion: promotion.termsVersion,
          conditionsSnapshot: built.json,
          conditionsDigest: built.digest,
          effectiveStartOn: built.calendar.effectiveStartOn,
          registeredAt,
          commitmentEndsOn: built.calendar.commitmentEndsOn,
          paidPeriodStartsOn: built.calendar.paidPeriodStartsOn,
          calendarEndsOn: built.calendar.calendarEndsOn,
          idempotencyKey,
          createdByUserId: actor,
          occurredAt: referenceNow,
        },
        stages: built.calendar.stages,
      });
      await billingCommercialPromotionAdhesionRepository.insertEvent(transaction, {
        id: randomUUID(),
        companyId,
        adhesionId,
        eventType: "CREATED",
        fromStatus: null,
        toStatus: "PENDING",
        actorUserId: actor,
        occurredAt: referenceNow,
        idempotencyKey,
        payloadJson: canonicalJson({
          conditionsDigest: built.digest,
          effectiveStartOn,
          registeredAt: registeredAt.toISOString(),
        }),
      });
      const created = await billingCommercialPromotionAdhesionRepository.findById(
        companyId,
        adhesionId,
        transaction,
      );
      if (!created) {
        throw new AppError(500, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "No se pudo leer la adhesión creada.");
      }
      return {
        record: await adhesionView(created, companyId, referenceNow, transaction),
        idempotentReplay: false,
      };
    };
    if (input.enlistedTransaction) {
      try {
        return await execute(input.enlistedTransaction);
      } catch (error) {
        throw mapPromotionPersistenceError(error);
      }
    }
    return run(execute);
  },

  async getAdhesion(input: {
    companyId: string;
    adhesionId: string;
    referenceNow?: Date;
  }): Promise<BillingCommercialPromotionAdhesionView> {
    const companyId = companyIdOf(input.companyId);
    const adhesionId = adhesionIdOf(input.adhesionId);
    const adhesion = await billingCommercialPromotionAdhesionRepository.findById(companyId, adhesionId);
    if (!adhesion) {
      throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
    }
    return adhesionView(adhesion, companyId, input.referenceNow ?? new Date());
  },

  async listAdhesionEvents(input: {
    companyId: string;
    adhesionId: string;
  }): Promise<BillingCommercialPromotionAdhesionEventRecord[]> {
    const companyId = companyIdOf(input.companyId);
    const adhesionId = adhesionIdOf(input.adhesionId);
    const adhesion = await billingCommercialPromotionAdhesionRepository.findById(companyId, adhesionId);
    if (!adhesion) {
      throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
    }
    return billingCommercialPromotionAdhesionRepository.listEvents(companyId, adhesionId);
  },

  async transitionAdhesion(input: {
    companyId: string;
    adhesionId: string;
    toStatus: string;
    actorUserId: string;
    idempotencyKey: string;
    referenceNow?: Date;
    asPlatformAdmin?: boolean;
  }): Promise<BillingCommercialPromotionMutationResult<BillingCommercialPromotionAdhesionView>> {
    const companyId = companyIdOf(input.companyId);
    const adhesionId = adhesionIdOf(input.adhesionId);
    const actor = actorId(input.actorUserId);
    const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
    const toStatus = assertAdhesionStatus(input.toStatus);
    const referenceNow = input.referenceNow ?? new Date();
    return run(async (transaction) => {
      await requireUser(actor, transaction);
      await assertPromotionAdhesionOperator({
        companyId,
        actorUserId: actor,
        asPlatformAdmin: input.asPlatformAdmin,
      });
      const adhesion = await loadAdhesionForUpdate(transaction, companyId, adhesionId);
      const existingEvent = await billingCommercialPromotionAdhesionRepository.findEventByKey(
        companyId,
        idempotencyKey,
        transaction,
      );
      if (
        assertAdhesionEventReplay({
          event: existingEvent,
          adhesionId,
          actorUserId: actor,
          eventType: "STATUS_CHANGED",
          toStatus,
        }) === "replay"
      ) {
        return {
          record: await adhesionView(adhesion, companyId, referenceNow, transaction),
          idempotentReplay: true,
        };
      }
      if (adhesion.status === toStatus) {
        throw new AppError(
          409,
          "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
          "La adhesión ya está en ese estado.",
        );
      }
      const stages = await billingCommercialPromotionAdhesionRepository.listStages(
        companyId,
        adhesionId,
        transaction,
      );
      const acceptance = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
        companyId,
        adhesionId,
        transaction,
      );
      const decision = assertAdhesionTransition({
        from: adhesion.status,
        to: toStatus,
        acceptanceResumeStatus: adhesion.acceptanceResumeStatus,
        stages,
        referenceNow,
        calendarEndsOn: adhesion.calendarEndsOn,
        acceptance: acceptance
          ? {
              termsVersion: acceptance.termsVersion,
              conditionsDigest: acceptance.conditionsDigest,
              acceptedAt: new Date(acceptance.acceptedAt),
            }
          : null,
        adhesionTermsVersion: adhesion.termsVersion,
        adhesionConditionsDigest: adhesion.conditionsDigest,
      });
      const updated = await billingCommercialPromotionAdhesionRepository.updateStatus(transaction, {
        companyId,
        adhesionId,
        fromStatus: adhesion.status,
        toStatus,
        acceptanceResumeStatus: decision.acceptanceResumeStatus,
        updatedAt: referenceNow,
      });
      if (!updated) {
        throw new AppError(
          409,
          "BILLING_PROMOTION_INVALID_ADHESION_TRANSITION",
          "La adhesión cambió de estado durante la operación.",
        );
      }
      await billingCommercialPromotionAdhesionRepository.insertEvent(transaction, {
        id: randomUUID(),
        companyId,
        adhesionId,
        eventType: "STATUS_CHANGED",
        fromStatus: adhesion.status,
        toStatus,
        actorUserId: actor,
        occurredAt: referenceNow,
        idempotencyKey,
        payloadJson: canonicalJson({ from: adhesion.status, to: toStatus }),
      });
      const current = await billingCommercialPromotionAdhesionRepository.findById(
        companyId,
        adhesionId,
        transaction,
      );
      if (!current) {
        throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
      }
      return {
        record: await adhesionView(current, companyId, referenceNow, transaction),
        idempotentReplay: false,
      };
    });
  },

  async cancelAdhesion(input: {
    companyId: string;
    adhesionId: string;
    actorUserId: string;
    idempotencyKey: string;
    reason: string;
    referenceNow?: Date;
    asPlatformAdmin?: boolean;
  }): Promise<BillingCommercialPromotionMutationResult<BillingCommercialPromotionAdhesionView>> {
    const companyId = companyIdOf(input.companyId);
    const adhesionId = adhesionIdOf(input.adhesionId);
    const actor = actorId(input.actorUserId);
    const referenceNow = input.referenceNow ?? new Date();
    return run(async (transaction) => {
      await requireUser(actor, transaction);
      await assertPromotionAdhesionOperator({
        companyId,
        actorUserId: actor,
        asPlatformAdmin: input.asPlatformAdmin,
      });
      const adhesion = await loadAdhesionForUpdate(transaction, companyId, adhesionId);
      const requestedKey = assertIdempotencyKey(input.idempotencyKey);
      const existingEvent = await billingCommercialPromotionAdhesionRepository.findEventByKey(
        companyId,
        requestedKey,
        transaction,
      );
      if (existingEvent) {
        assertAdhesionEventReplay({
          event: existingEvent,
          adhesionId,
          actorUserId: actor,
          eventType: "CANCELLED",
          toStatus: "CANCELLED",
        });
        if (
          adhesion.status === "CANCELLED" &&
          adhesion.cancellationReason === input.reason.trim() &&
          adhesion.cancelledByUserId === actor
        ) {
          return {
            record: await adhesionView(adhesion, companyId, referenceNow, transaction),
            idempotentReplay: true,
          };
        }
        throw new AppError(
          409,
          "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
          "La clave de idempotencia ya se usó para otra operación.",
        );
      }
      if (adhesion.status === "CANCELLED" || adhesion.status === "COMPLETED") {
        throw new AppError(409, "BILLING_PROMOTION_ADHESION_TERMINAL", "La adhesión ya está cerrada.");
      }
      const acceptanceRecordEarly =
        await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
          companyId,
          adhesionId,
          transaction,
        );
      const conditionsEarly = parseStoredPromotionSnapshot(
        adhesion.conditionsSnapshot,
        adhesion.conditionsDigest,
      );
      const calendarDateEarly = calendarDateInTimeZone(referenceNow, conditionsEarly.calendar.timeZone);
      const penaltyPreviewEarly = assessCancellationPenalty({
        phase: classifyCancellationPhase({
          status: adhesion.status,
          calendarDate: calendarDateEarly,
          calendar: conditionsEarly.calendar,
          acceptance: acceptanceRecordEarly
            ? {
                termsVersion: acceptanceRecordEarly.termsVersion,
                conditionsDigest: acceptanceRecordEarly.conditionsDigest,
                acceptedAt: new Date(acceptanceRecordEarly.acceptedAt),
              }
            : null,
          adhesionTermsVersion: adhesion.termsVersion,
          adhesionConditionsDigest: adhesion.conditionsDigest,
          commitmentStartedOn: adhesion.commitmentStartedOn,
          referenceNow,
        }),
        policy: resolveCancellationPolicyFromSnapshot(conditionsEarly),
        conditions: conditionsEarly,
        calendarDate: calendarDateEarly,
        commitmentStartedOn: adhesion.commitmentStartedOn,
      });
      if (!input.asPlatformAdmin) {
        const hasPenalty =
          penaltyPreviewEarly.totalPenaltyAmount !== null &&
          compareDecimal18_6(penaltyPreviewEarly.totalPenaltyAmount, "0") > 0;
        if (penaltyPreviewEarly.requiresAdministrativeResolution || hasPenalty) {
          throw new AppError(
            409,
            "BILLING_PROMOTION_CANCELLATION_REQUIRES_ADMIN",
            "Esta baja requiere evaluación administrativa. Use la solicitud de cancelación.",
          );
        }
      }
      const requested = assertAdhesionCancellation({
        from: adhesion.status,
        reason: input.reason,
        idempotencyKey: requestedKey,
        adhesionIdempotencyKey: adhesion.idempotencyKey,
      });
      const acceptanceRecord = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
        companyId,
        adhesionId,
        transaction,
      );
      const conditions = parseStoredPromotionSnapshot(
        adhesion.conditionsSnapshot,
        adhesion.conditionsDigest,
      );
      const calendarDate = calendarDateInTimeZone(referenceNow, conditions.calendar.timeZone);
      const cancellationPhase = classifyCancellationPhase({
        status: adhesion.status,
        calendarDate,
        calendar: conditions.calendar,
        acceptance: acceptanceRecord
          ? {
              termsVersion: acceptanceRecord.termsVersion,
              conditionsDigest: acceptanceRecord.conditionsDigest,
              acceptedAt: new Date(acceptanceRecord.acceptedAt),
            }
          : null,
        adhesionTermsVersion: adhesion.termsVersion,
        adhesionConditionsDigest: adhesion.conditionsDigest,
        commitmentStartedOn: adhesion.commitmentStartedOn,
        referenceNow,
      });
      const penaltyAssessment = assessCancellationPenalty({
        phase: cancellationPhase,
        policy: resolveCancellationPolicyFromSnapshot(conditions),
        conditions,
        calendarDate,
        commitmentStartedOn: adhesion.commitmentStartedOn,
      });
      const pendingCancellationRequest =
        await billingCommercialPromotionAdhesionRepository.findLatestCancellationRequest(
          companyId,
          adhesionId,
          transaction,
        );
      const cancelled = await billingCommercialPromotionAdhesionRepository.cancel(transaction, {
        companyId,
        adhesionId,
        fromStatus: adhesion.status,
        cancelledAt: referenceNow,
        cancelledByUserId: actor,
        cancellationReason: requested.reason,
        cancellationIdempotencyKey: requested.idempotencyKey,
      });
      if (!cancelled) {
        throw new AppError(409, "BILLING_PROMOTION_ADHESION_TERMINAL", "La adhesión ya está cerrada.");
      }
      await billingCommercialPromotionAdhesionRepository.insertEvent(transaction, {
        id: randomUUID(),
        companyId,
        adhesionId,
        eventType: "CANCELLED",
        fromStatus: adhesion.status,
        toStatus: "CANCELLED",
        actorUserId: actor,
        occurredAt: referenceNow,
        idempotencyKey: requested.idempotencyKey,
        payloadJson: canonicalJson({
          reason: requested.reason,
          phase: cancellationPhase,
          penaltyPreview: penaltyAssessment,
          resolvedCancellationRequestId: pendingCancellationRequest?.id ?? null,
          resolvedCancellationRequestKey: pendingCancellationRequest?.idempotencyKey ?? null,
        }),
      });
      await billingCommercialPromotionAdhesionRepository.insertEvent(transaction, {
        id: randomUUID(),
        companyId,
        adhesionId,
        eventType: "CANCELLATION_ASSESSED",
        fromStatus: adhesion.status,
        toStatus: "CANCELLED",
        actorUserId: actor,
        occurredAt: referenceNow,
        idempotencyKey: derivePromotionAdhesionIdempotencyKey("cancel-assess", [
          adhesionId,
          requested.idempotencyKey,
        ]),
        payloadJson: canonicalJson(penaltyAssessment),
      });
      const current = await billingCommercialPromotionAdhesionRepository.findById(
        companyId,
        adhesionId,
        transaction,
      );
      if (!current) {
        throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
      }
      return {
        record: await adhesionView(current, companyId, referenceNow, transaction),
        idempotentReplay: false,
      };
    });
  },

  async recordAcceptance(input: {
    companyId: string;
    adhesionId: string;
    acceptedByUserId: string;
    idempotencyKey: string;
    termsVersion: string;
    conditionsSnapshot?: BillingCommercialPromotionConditionsSnapshot | null;
    conditionsDigest?: string | null;
    referenceNow?: Date;
  }): Promise<BillingCommercialPromotionMutationResult<BillingCommercialPromotionAcceptanceRecord>> {
    const companyId = companyIdOf(input.companyId);
    const adhesionId = adhesionIdOf(input.adhesionId);
    const acceptedByUserId = actorId(input.acceptedByUserId);
    const idempotencyKey = assertIdempotencyKey(input.idempotencyKey);
    const referenceNow = input.referenceNow ?? new Date();
    const snapshotDigest = input.conditionsSnapshot
      ? digestPromotionSnapshot(input.conditionsSnapshot)
      : null;
    const explicitDigest = input.conditionsDigest?.trim().toLowerCase() || null;
    if (snapshotDigest && explicitDigest && snapshotDigest !== explicitDigest) {
      throw new AppError(
        409,
        "BILLING_PROMOTION_ACCEPTANCE_IMMUTABLE",
        "La huella no coincide con el snapshot enviado.",
      );
    }
    const suppliedDigest = snapshotDigest ?? explicitDigest;
    return run(async (transaction) => {
      await requireUser(acceptedByUserId, transaction);
      const adhesion = await loadAdhesionForUpdate(transaction, companyId, adhesionId);
      if (idempotencyKey === adhesion.idempotencyKey) {
        throw new AppError(
          400,
          "BILLING_PROMOTION_INVALID_IDEMPOTENCY_KEY",
          "La aceptación necesita una clave distinta de la adhesión.",
        );
      }
      const existingEvent = await billingCommercialPromotionAdhesionRepository.findEventByKey(
        companyId,
        idempotencyKey,
        transaction,
      );
      if (existingEvent) {
        assertAdhesionEventReplay({
          event: existingEvent,
          adhesionId,
          actorUserId: acceptedByUserId,
          eventType: "ACCEPTANCE_RECORDED",
          toStatus: existingEvent.toStatus ?? adhesion.status,
        });
      }
      const existingByKey = await billingCommercialPromotionAdhesionRepository.findAcceptanceByKey(
        companyId,
        idempotencyKey,
        transaction,
      );
      const existingForAdhesion =
        await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
          companyId,
          adhesionId,
          transaction,
        );
      const decision = resolveAcceptance({
        adhesionId,
        adhesionStatus: adhesion.status,
        adhesionTermsVersion: adhesion.termsVersion,
        adhesionDigest: adhesion.conditionsDigest,
        adhesionSnapshotJson: adhesion.conditionsSnapshot,
        acceptedByUserId,
        termsVersion: input.termsVersion,
        conditionsDigest: suppliedDigest,
        existingByKey,
        existingForAdhesion,
      });
      if (decision === "replay") {
        if (!existingByKey || existingByKey.companyId !== companyId) {
          throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
        }
        return { record: existingByKey, idempotentReplay: true };
      }
      if (existingEvent) {
        throw new AppError(
          409,
          "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
          "La clave de idempotencia ya se usó para otra operación.",
        );
      }
      const storedConditions = parseStoredPromotionSnapshot(
        adhesion.conditionsSnapshot,
        adhesion.conditionsDigest,
      );
      assertPromotionConditionsAcceptable(storedConditions);
      const company = await companyRepository.findById(companyId, transaction);
      const membership = await userCompanyMembershipRepository.findMembership(
        acceptedByUserId,
        companyId,
        transaction,
      );
      assertContractualAcceptanceAuthority({
        companyId,
        companyStatus: company?.status ?? null,
        membership,
      });
      const acceptanceId = randomUUID();
      await billingCommercialPromotionAdhesionRepository.insertAcceptance(transaction, {
        id: acceptanceId,
        companyId,
        adhesionId,
        acceptedByUserId,
        acceptedAt: referenceNow,
        termsVersion: adhesion.termsVersion,
        conditionsSnapshot: adhesion.conditionsSnapshot,
        conditionsDigest: adhesion.conditionsDigest,
        idempotencyKey,
      });
      const stages = await billingCommercialPromotionAdhesionRepository.listStages(
        companyId,
        adhesionId,
        transaction,
      );
      const plannedCommitmentStartOn = firstCommitmentStageStartOn(stages);
      if (plannedCommitmentStartOn) {
        const effectiveCommitmentStartedOn = resolveEffectiveCommitmentStartedOn({
          plannedCommitmentStartOn,
          acceptedAt: referenceNow,
          timeZone: storedConditions.calendar.timeZone,
        });
        await billingCommercialPromotionAdhesionRepository.setCommitmentStartedOnIfEmpty(
          transaction,
          {
            companyId,
            adhesionId,
            commitmentStartedOn: effectiveCommitmentStartedOn,
          },
        );
      }
      await billingCommercialPromotionAdhesionRepository.insertEvent(transaction, {
        id: randomUUID(),
        companyId,
        adhesionId,
        eventType: "ACCEPTANCE_RECORDED",
        fromStatus: adhesion.status,
        toStatus: adhesion.status,
        actorUserId: acceptedByUserId,
        occurredAt: referenceNow,
        idempotencyKey,
        payloadJson: canonicalJson({
          acceptanceId,
          termsVersion: adhesion.termsVersion,
          conditionsDigest: adhesion.conditionsDigest,
        }),
      });
      const created = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
        companyId,
        adhesionId,
        transaction,
      );
      if (!created) {
        throw new AppError(
          500,
          "BILLING_PROMOTION_ACCEPTANCE_NOT_ALLOWED",
          "No se pudo leer la aceptación registrada.",
        );
      }
      return { record: created, idempotentReplay: false };
    });
  },

  async previewCancellationPenalty(input: {
    companyId: string;
    adhesionId: string;
    actorUserId: string;
    referenceNow?: Date;
    asPlatformAdmin?: boolean;
  }): Promise<PromotionCancellationPenaltyAssessment> {
    const companyId = companyIdOf(input.companyId);
    const adhesionId = adhesionIdOf(input.adhesionId);
    const actor = actorId(input.actorUserId);
    await assertPromotionAdhesionOperator({
      companyId,
      actorUserId: actor,
      asPlatformAdmin: input.asPlatformAdmin,
    });
    const referenceNow = input.referenceNow ?? new Date();
    const adhesion = await billingCommercialPromotionAdhesionRepository.findById(companyId, adhesionId);
    if (!adhesion) {
      throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
    }
    if (adhesion.status === "CANCELLED" || adhesion.status === "COMPLETED") {
      throw new AppError(409, "BILLING_PROMOTION_ADHESION_TERMINAL", "La adhesión ya está cerrada.");
    }
    const acceptanceRecord = await billingCommercialPromotionAdhesionRepository.findAcceptanceByAdhesion(
      companyId,
      adhesionId,
    );
    const conditions = parseStoredPromotionSnapshot(
      adhesion.conditionsSnapshot,
      adhesion.conditionsDigest,
    );
    const calendarDate = calendarDateInTimeZone(referenceNow, conditions.calendar.timeZone);
    return assessCancellationPenalty({
      phase: classifyCancellationPhase({
        status: adhesion.status,
        calendarDate,
        calendar: conditions.calendar,
        acceptance: acceptanceRecord
          ? {
              termsVersion: acceptanceRecord.termsVersion,
              conditionsDigest: acceptanceRecord.conditionsDigest,
              acceptedAt: new Date(acceptanceRecord.acceptedAt),
            }
          : null,
        adhesionTermsVersion: adhesion.termsVersion,
        adhesionConditionsDigest: adhesion.conditionsDigest,
        commitmentStartedOn: adhesion.commitmentStartedOn,
        referenceNow,
      }),
      policy: resolveCancellationPolicyFromSnapshot(conditions),
      conditions,
      calendarDate,
      commitmentStartedOn: adhesion.commitmentStartedOn,
    });
  },

  async requestClientCancellation(input: {
    companyId: string;
    adhesionId: string;
    actorUserId: string;
    idempotencyKey: string;
    reason: string;
    referenceNow?: Date;
  }): Promise<
    BillingCommercialPromotionMutationResult<BillingCommercialPromotionAdhesionView> & {
      outcome: "CANCELLED" | "CANCELLATION_REQUESTED";
      penaltyPreview: PromotionCancellationPenaltyAssessment;
    }
  > {
    const companyId = companyIdOf(input.companyId);
    const adhesionId = adhesionIdOf(input.adhesionId);
    const actor = actorId(input.actorUserId);
    const requestedKey = assertIdempotencyKey(input.idempotencyKey);
    const referenceNow = input.referenceNow ?? new Date();
    const existingEarly = await billingCommercialPromotionAdhesionRepository.findEventByKey(
      companyId,
      requestedKey,
    );
    if (existingEarly) {
      const adhesionPeek = await billingCommercialPromotionAdhesionRepository.findById(
        companyId,
        adhesionId,
      );
      if (!adhesionPeek) {
        throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
      }
      if (existingEarly.eventType === "CANCELLATION_REQUESTED") {
        assertAdhesionEventReplay({
          event: existingEarly,
          adhesionId,
          actorUserId: actor,
          eventType: "CANCELLATION_REQUESTED",
          toStatus: existingEarly.toStatus ?? adhesionPeek.status,
        });
        const penaltyPreview = assertCancellationRequestReplayPayload({
          event: existingEarly,
          adhesionId,
          actorUserId: actor,
          reason: input.reason,
        });
        return {
          record: await adhesionView(adhesionPeek, companyId, referenceNow),
          idempotentReplay: true,
          outcome: "CANCELLATION_REQUESTED",
          penaltyPreview,
        };
      }
      if (existingEarly.eventType === "CANCELLED") {
        assertAdhesionEventReplay({
          event: existingEarly,
          adhesionId,
          actorUserId: actor,
          eventType: "CANCELLED",
          toStatus: "CANCELLED",
        });
        const cancelledPayload = parseCancellationRequestEventPayload(existingEarly.payloadJson);
        if (cancelledPayload?.reason?.trim() !== input.reason.trim()) {
          throw new AppError(
            409,
            "BILLING_PROMOTION_IDEMPOTENCY_CONFLICT",
            "La clave de idempotencia ya se usó con otro motivo.",
          );
        }
        const penaltyPreview =
          cancelledPayload?.penaltyPreview ??
          (await billingCommercialPromotionService.previewCancellationPenalty({
            companyId,
            adhesionId,
            actorUserId: actor,
            referenceNow: new Date(existingEarly.occurredAt),
          }));
        return {
          record: await adhesionView(adhesionPeek, companyId, referenceNow),
          idempotentReplay: true,
          outcome: "CANCELLED",
          penaltyPreview,
        };
      }
    }
    const penaltyPreview = await billingCommercialPromotionService.previewCancellationPenalty({
      companyId,
      adhesionId,
      actorUserId: actor,
      referenceNow,
    });
  const trialWithoutPenalty =
      penaltyPreview.phase === "TRIAL_NO_COMMITMENT" &&
      !penaltyPreview.requiresAdministrativeResolution;
    const hasPenalty =
      penaltyPreview.totalPenaltyAmount !== null &&
      compareDecimal18_6(penaltyPreview.totalPenaltyAmount, "0") > 0;
    if (trialWithoutPenalty || (!penaltyPreview.requiresAdministrativeResolution && !hasPenalty)) {
      const cancelled = await billingCommercialPromotionService.cancelAdhesion({
        companyId,
        adhesionId,
        actorUserId: actor,
        idempotencyKey: requestedKey,
        reason: input.reason,
        referenceNow,
      });
      return { ...cancelled, outcome: "CANCELLED", penaltyPreview };
    }
    return run(async (transaction) => {
      await requireUser(actor, transaction);
      await assertPromotionAdhesionOperator({ companyId, actorUserId: actor });
      const adhesion = await loadAdhesionForUpdate(transaction, companyId, adhesionId);
      const existingEvent = await billingCommercialPromotionAdhesionRepository.findEventByKey(
        companyId,
        requestedKey,
        transaction,
      );
      if (existingEvent?.eventType === "CANCELLATION_REQUESTED") {
        assertAdhesionEventReplay({
          event: existingEvent,
          adhesionId,
          actorUserId: actor,
          eventType: "CANCELLATION_REQUESTED",
          toStatus: existingEvent.toStatus ?? adhesion.status,
        });
        const replayPenalty = assertCancellationRequestReplayPayload({
          event: existingEvent,
          adhesionId,
          actorUserId: actor,
          reason: input.reason,
        });
        return {
          record: await adhesionView(adhesion, companyId, referenceNow, transaction),
          idempotentReplay: true,
          outcome: "CANCELLATION_REQUESTED",
          penaltyPreview: replayPenalty,
        };
      }
      if (adhesion.status === "CANCELLED" || adhesion.status === "COMPLETED") {
        throw new AppError(409, "BILLING_PROMOTION_ADHESION_TERMINAL", "La adhesión ya está cerrada.");
      }
      const pendingRequest =
        await billingCommercialPromotionAdhesionRepository.findLatestCancellationRequest(
          companyId,
          adhesionId,
          transaction,
        );
      if (
        pendingRequest &&
        !existingEvent &&
        pendingRequest.idempotencyKey &&
        pendingRequest.idempotencyKey !== requestedKey
      ) {
        throw new AppError(
          409,
          "BILLING_PROMOTION_CANCELLATION_REQUEST_PENDING",
          "Ya existe una solicitud de baja pendiente de evaluación.",
        );
      }
      const trimmedReason = input.reason.trim();
      if (!trimmedReason) {
        throw new AppError(400, "BILLING_PROMOTION_INVALID_REASON", "Indique el motivo de la baja.");
      }
      await billingCommercialPromotionAdhesionRepository.insertEvent(transaction, {
        id: randomUUID(),
        companyId,
        adhesionId,
        eventType: "CANCELLATION_REQUESTED",
        fromStatus: adhesion.status,
        toStatus: adhesion.status,
        actorUserId: actor,
        occurredAt: referenceNow,
        idempotencyKey: requestedKey,
        payloadJson: canonicalJson({
          reason: trimmedReason,
          penaltyPreview,
        }),
      });
      const current = await billingCommercialPromotionAdhesionRepository.findById(
        companyId,
        adhesionId,
        transaction,
      );
      if (!current) {
        throw new AppError(404, "BILLING_PROMOTION_ADHESION_NOT_FOUND", "Adhesión no encontrada.");
      }
      return {
        record: await adhesionView(current, companyId, referenceNow, transaction),
        idempotentReplay: false,
        outcome: "CANCELLATION_REQUESTED",
        penaltyPreview,
      };
    });
  },
};
