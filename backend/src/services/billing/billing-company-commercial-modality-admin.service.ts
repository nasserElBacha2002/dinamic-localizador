import sql from "mssql";
import { ALL_COMPANY_MODULE_KEYS } from "../../constants/company-modules";
import type { BillingPeriod, BillingPriceKind } from "../../constants/billing-catalog";
import {
  BILLING_TRIAL_REFERENCE_MARKER,
  defaultTrialDurationDays,
  defaultTrialSeatMax,
} from "../../constants/billing-trial";
import type { CommercialModality } from "../../constants/commercial-modality";
import { getPool } from "../../database/connection";
import { AppError } from "../../errors/app-error";
import { companyRepository } from "../../repositories/companies/company.repository";
import type { CreatePlatformCompanyInput } from "../../schemas/platform-company.schema";
import { billingCompanyExemptionRepository } from "../../repositories/billing/billing-company-exemption.repository";
import { createCompanyWithinTransaction } from "../companies/platform-company-create.core";
import { billingCompanyExemptionAdminService } from "./billing-company-exemption-admin.service";
import { billingCommercialModalityRepository } from "../../repositories/billing/billing-commercial-modality.repository";
import { billingSubscriptionRepository } from "../../repositories/billing/billing-subscription.repository";
import { billingPolicyService } from "./billing-policy.service";
import { billingSubscriptionService } from "./billing-subscription.service";
import type { BillingSubscription } from "../../types/billing-subscription";
import { seedBillingTrialPlan } from "./billing-trial-plan.seed";
import { auditService } from "../audit.service";
import {
  acquireTransactionAppLock,
  billingSubscriptionCompanyLockResource,
} from "../../utils/sql-app-lock";
import { tryReplayPaidTrialConversion } from "../../utils/billing/trial-paid-conversion-idempotency";
export type CommercialOnboardingModality =
  | "TRIAL"
  | "STANDARD"
  | "CUSTOM"
  | "EXEMPTION_TEMP"
  | "EXEMPTION_PERM";

const assertFutureInstant = (value: Date, code: string, message: string): void => {
  if (Number.isNaN(value.getTime())) {
    throw new AppError(400, code, message);
  }
};

const resolveSubscriptionForTrialConversion = async (
  companyId: string,
): Promise<BillingSubscription | null> => {
  const at = new Date();
  const activeTrial = await billingCommercialModalityRepository.findActiveTrialTerm(
    companyId,
    at,
    null,
  );
  if (activeTrial) {
    return activeTrial.subscription;
  }
  const expiredTrial = await billingCommercialModalityRepository.findMostRecentExpiredTrialTerm(
    companyId,
    at,
    null,
  );
  if (expiredTrial) {
    return billingSubscriptionRepository.findById(expiredTrial.billingSubscriptionId);
  }
  return billingSubscriptionService.getCurrentSubscription(companyId, at);
};

const resolveIdentityConflict = async (companyName: string): Promise<void> => {
  const existing = await companyRepository.findByName(companyName.trim());
  if (existing) {
    throw new AppError(
      409,
      "COMMERCIAL_ONBOARDING_COMPANY_EXISTS",
      "Ya existe una empresa con ese nombre. Resolvé el conflicto antes de continuar.",
    );
  }
};

export const billingCompanyCommercialModalityAdminService = {
  async getCompanyCommercialPolicy(companyId: string) {
    return billingPolicyService.getCompanyBillingPolicy(companyId);
  },

  async createCompanyWithCommercialModality(input: {
    company: CreatePlatformCompanyInput;
    modality: CommercialOnboardingModality;
    actorUserId: string;
    adminRequestKey?: string | null;
    trialEndsAt?: Date | null;
    subscription?: {
      billingPlanId: string;
      billingPlanTierId?: string | null;
      agreedAmount: string;
      currency: string;
      billingPeriod: BillingPeriod;
      priceKind?: BillingPriceKind;
      seatMin: number;
      seatMax?: number | null;
      billingPlanPriceId?: string | null;
      effectiveFrom?: Date;
      effectiveTo?: Date | null;
    };
    temporaryExemption?: {
      exemptionReason: string;
      expiresAt: Date;
    };
    permanentExemptionReason?: string | null;
  }) {
    await resolveIdentityConflict(input.company.name);

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      const modules =
        input.modality === "EXEMPTION_PERM"
          ? [...ALL_COMPANY_MODULE_KEYS]
          : input.company.modules?.length
            ? input.company.modules
            : [...ALL_COMPANY_MODULE_KEYS];

      const created = await createCompanyWithinTransaction(
        transaction,
        { ...input.company, modules },
        input.actorUserId,
        { invitationOrigin: "COMPANY_CREATE" },
      );

      let subscription = null;
      const effectiveFrom = input.subscription?.effectiveFrom ?? new Date();

      if (input.modality === "EXEMPTION_PERM") {
        const reason =
          input.permanentExemptionReason?.trim() ||
          "Exención comercial permanente otorgada por plataforma.";
        await billingCompanyExemptionRepository.insertPermanentIfAbsentInTransaction(transaction, {
          companyId: created.company.id,
          exemptionReason: reason,
          createdSource: "MANUAL_BREAKGLASS",
          createdByUserId: input.actorUserId,
        });
      } else if (input.modality === "EXEMPTION_TEMP") {
        if (!input.temporaryExemption) {
          throw new AppError(
            400,
            "COMMERCIAL_EXEMPTION_TEMP_REQUIRED",
            "Debés indicar motivo y vigencia de la exención temporal.",
          );
        }
        assertFutureInstant(
          input.temporaryExemption.expiresAt,
          "BILLING_EXEMPTION_INVALID_EXPIRY",
          "La vigencia debe ser futura.",
        );
        await billingCompanyExemptionRepository.insertTemporaryInTransaction(transaction, {
          companyId: created.company.id,
          exemptionReason: input.temporaryExemption.exemptionReason,
          expiresAt: input.temporaryExemption.expiresAt,
          createdSource: "MANUAL_BREAKGLASS",
          createdByUserId: input.actorUserId,
        });
      } else if (input.modality === "TRIAL") {
        const trial = await seedBillingTrialPlan();
        const trialEndsAt =
          input.trialEndsAt ??
          new Date(effectiveFrom.getTime() + defaultTrialDurationDays() * 24 * 60 * 60 * 1000);
        subscription = await billingSubscriptionService.createAdminSubscription({
          companyId: created.company.id,
          billingPlanId: trial.planId,
          billingPlanTierId: trial.tierId,
          effectiveFrom,
          effectiveTo: trialEndsAt,
          enlistedTransaction: transaction,
          adminRequestKey: input.adminRequestKey,
          initialTerms: {
            agreedAmount: "0",
            currency: "USD",
            billingPeriod: "MONTHLY",
            priceKind: "PROMOTIONAL",
            billingPlanPriceId: trial.priceId,
            seatMin: 1,
            seatMax: defaultTrialSeatMax(),
            effectiveFrom,
            effectiveTo: trialEndsAt,
            contractKind: "STANDARD_TRIAL",
            commercialReference: BILLING_TRIAL_REFERENCE_MARKER,
            createdByUserId: input.actorUserId,
            adminRequestKey: input.adminRequestKey,
          },
        });
      } else {
        if (!input.subscription) {
          throw new AppError(
            400,
            "COMMERCIAL_SUBSCRIPTION_REQUIRED",
            "Debés indicar los datos contractuales para STANDARD o CUSTOM.",
          );
        }
        subscription = await billingSubscriptionService.createAdminSubscription({
          companyId: created.company.id,
          billingPlanId: input.subscription.billingPlanId,
          billingPlanTierId: input.subscription.billingPlanTierId,
          effectiveFrom,
          effectiveTo: input.subscription.effectiveTo ?? null,
          enlistedTransaction: transaction,
          adminRequestKey: input.adminRequestKey,
          initialTerms: {
            agreedAmount: input.subscription.agreedAmount,
            currency: input.subscription.currency,
            billingPeriod: input.subscription.billingPeriod,
            priceKind: input.subscription.priceKind,
            billingPlanPriceId: input.subscription.billingPlanPriceId,
            seatMin: input.subscription.seatMin,
            seatMax: input.subscription.seatMax,
            effectiveFrom,
            effectiveTo: input.subscription.effectiveTo ?? null,
            contractKind:
              input.modality === "CUSTOM" ? "CUSTOM_NEGOTIATED" : "STANDARD_PAID",
            createdByUserId: input.actorUserId,
            adminRequestKey: input.adminRequestKey,
          },
        });
      }

      await auditService.log(
        created.company.id,
        {
          entityType: "company",
          entityId: created.company.id,
          action: "COMMERCIAL_ONBOARDING",
          userId: input.actorUserId,
          newData: {
            modality: input.modality,
            subscriptionId: subscription?.id ?? null,
          },
        },
        transaction,
      );

      await transaction.commit();

      const billingPolicy = await billingPolicyService.getCompanyBillingPolicy(created.company.id);
      return {
        company: created.company,
        invitationId: created.invitation.id,
        subscription,
        billingPolicy,
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async extendTrial(input: {
    companyId: string;
    newTrialEndsAt: Date;
    actorUserId: string;
    adminRequestKey?: string | null;
  }) {
    const policy = await billingPolicyService.getCompanyBillingPolicy(input.companyId);
    if (policy.commercialModality !== "TRIAL") {
      throw new AppError(
        409,
        "COMMERCIAL_TRIAL_NOT_ACTIVE",
        "La empresa no tiene una prueba activa para extender.",
      );
    }

    const subscription = await billingSubscriptionService.getCurrentSubscription(input.companyId);
    if (!subscription) {
      throw new AppError(404, "BILLING_SUBSCRIPTION_NOT_FOUND", "Suscripción comercial no encontrada.");
    }
    const currentTerms = await billingSubscriptionService.getCurrentTerms(subscription.id);
    if (!currentTerms || currentTerms.contractKind !== "STANDARD_TRIAL") {
      throw new AppError(
        409,
        "COMMERCIAL_TRIAL_TERMS_INVALID",
        "No hay condiciones de prueba vigentes para extender.",
      );
    }

    const effectiveFrom = currentTerms.effectiveTo
      ? new Date(currentTerms.effectiveTo)
      : new Date();
    return billingSubscriptionService.registerContractualTerms({
      subscriptionId: subscription.id,
      agreedAmount: currentTerms.agreedAmount,
      currency: currentTerms.currency,
      billingPeriod: currentTerms.billingPeriod,
      priceKind: currentTerms.priceKind,
      seatMin: currentTerms.seatMin,
      seatMax: currentTerms.seatMax,
      effectiveFrom,
      effectiveTo: input.newTrialEndsAt,
      contractKind: "STANDARD_TRIAL",
      createdByUserId: input.actorUserId,
      adminRequestKey: input.adminRequestKey,
      transactionAudit: {
        companyId: input.companyId,
        entityType: "billing_subscription_term",
        action: "COMMERCIAL_TRIAL_EXTENDED",
        userId: input.actorUserId,
        resolveEntityId: ({ term }) => term!.id,
        resolveNewData: ({ term }) => ({
          termId: term!.id,
          effectiveTo: term!.effectiveTo,
        }),
      },
    });
  },

  async convertTrial(input: {
    companyId: string;
    target: Extract<CommercialModality, "STANDARD" | "CUSTOM" | "EXEMPTION_TEMP" | "EXEMPTION_PERM">;
    actorUserId: string;
    adminRequestKey?: string | null;
    paidTerms?: {
      billingPlanId: string;
      billingPlanTierId?: string | null;
      agreedAmount: string;
      currency: string;
      billingPeriod: BillingPeriod;
      priceKind?: BillingPriceKind;
      seatMin: number;
      seatMax?: number | null;
      billingPlanPriceId?: string | null;
      effectiveFrom?: Date;
      effectiveTo?: Date | null;
    };
    temporaryExemption?: {
      exemptionReason: string;
      expiresAt: Date;
    };
    permanentExemptionReason?: string | null;
  }) {
    if (input.target === "STANDARD" || input.target === "CUSTOM") {
      if (!input.paidTerms) {
        throw new AppError(
          400,
          "COMMERCIAL_PAID_TERMS_REQUIRED",
          "Debés indicar condiciones contractuales para la conversión.",
        );
      }
      const trialSubscriptionForKey = await resolveSubscriptionForTrialConversion(input.companyId);
      const contractKind = input.target === "CUSTOM" ? "CUSTOM_NEGOTIATED" : "STANDARD_PAID";
      const replayed = await tryReplayPaidTrialConversion({
        companyId: input.companyId,
        adminRequestKey: input.adminRequestKey,
        paidTerms: input.paidTerms,
        contractKind,
        trialBillingPlanId: trialSubscriptionForKey?.billingPlanId ?? null,
      });
      if (replayed) {
        return billingPolicyService.getCompanyBillingPolicy(input.companyId);
      }
    }

    const policy = await billingPolicyService.getCompanyBillingPolicy(input.companyId);
    if (policy.commercialModality !== "TRIAL" && policy.commercialModality !== "TRIAL_EXPIRED_READ_ONLY") {
      throw new AppError(
        409,
        "COMMERCIAL_TRIAL_CONVERSION_INVALID",
        "Solo podés convertir empresas que estuvieron en período de prueba.",
      );
    }

    const finalizeTrialSubscriptionInTransaction = async (
      transaction: sql.Transaction,
      companyId: string,
    ): Promise<void> => {
      const trialSubscription = await resolveSubscriptionForTrialConversion(companyId);
      if (!trialSubscription) {
        return;
      }
      const endedAt = new Date();
      await billingSubscriptionService.finalizeSubscriptionInTransaction(transaction, {
        subscriptionId: trialSubscription.id,
        finalStatus: "ENDED",
        endedAt,
        effectiveTo: endedAt,
      });
    };

    if (input.target === "EXEMPTION_PERM") {
      const reason =
        input.permanentExemptionReason?.trim() ||
        "Conversión de prueba a exención permanente.";
      const pool = getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        await billingCompanyExemptionAdminService.grantPermanentExemptionInTransaction(transaction, {
          companyId: input.companyId,
          exemptionReason: reason,
          actorUserId: input.actorUserId,
        });
        await finalizeTrialSubscriptionInTransaction(transaction, input.companyId);
        await transaction.commit();
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
      return billingPolicyService.getCompanyBillingPolicy(input.companyId);
    }

    if (input.target === "EXEMPTION_TEMP") {
      if (!input.temporaryExemption) {
        throw new AppError(
          400,
          "COMMERCIAL_EXEMPTION_TEMP_REQUIRED",
          "Debés indicar motivo y vigencia de la exención temporal.",
        );
      }
      const pool = getPool();
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        await billingCompanyExemptionAdminService.grantTemporaryExemptionInTransaction(transaction, {
          companyId: input.companyId,
          exemptionReason: input.temporaryExemption.exemptionReason,
          expiresAt: input.temporaryExemption.expiresAt,
          actorUserId: input.actorUserId,
        });
        await finalizeTrialSubscriptionInTransaction(transaction, input.companyId);
        await transaction.commit();
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
      return billingPolicyService.getCompanyBillingPolicy(input.companyId);
    }

    if (!input.paidTerms) {
      throw new AppError(
        400,
        "COMMERCIAL_PAID_TERMS_REQUIRED",
        "Debés indicar condiciones contractuales para la conversión.",
      );
    }

    const subscription = await resolveSubscriptionForTrialConversion(input.companyId);
    if (!subscription) {
      throw new AppError(404, "BILLING_SUBSCRIPTION_NOT_FOUND", "Suscripción comercial no encontrada.");
    }

    const effectiveFrom = input.paidTerms.effectiveFrom ?? new Date();
    const contractKind = input.target === "CUSTOM" ? "CUSTOM_NEGOTIATED" : "STANDARD_PAID";
    const seatMax = input.paidTerms.seatMax === undefined ? null : input.paidTerms.seatMax;
    const planChange = input.paidTerms.billingPlanId !== subscription.billingPlanId;

    const transactionAudit = {
      companyId: input.companyId,
      entityType: "billing_subscription_term" as const,
      action: "COMMERCIAL_TRIAL_CONVERTED" as const,
      userId: input.actorUserId,
      resolveEntityId: ({ term }: { term?: { id: string } | null }) => term!.id,
      resolveNewData: ({ term }: { term?: { id: string; contractKind?: string | null } | null }) => ({
        termId: term!.id,
        contractKind: term!.contractKind,
        planChanged: planChange,
      }),
    };

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      await acquireTransactionAppLock(transaction, {
        resource: billingSubscriptionCompanyLockResource(input.companyId),
        timeoutError: new AppError(
          409,
          "BILLING_SUBSCRIPTION_LOCK_TIMEOUT",
          "No se pudo convertir la prueba. Reintentá.",
        ),
      });

      if (planChange) {
        await billingSubscriptionService.finalizeSubscriptionInTransaction(transaction, {
          subscriptionId: subscription.id,
          finalStatus: "ENDED",
          endedAt: effectiveFrom,
          effectiveTo: effectiveFrom,
        });
        await billingSubscriptionService.createAdminSubscription({
          companyId: input.companyId,
          billingPlanId: input.paidTerms.billingPlanId,
          billingPlanTierId: input.paidTerms.billingPlanTierId ?? null,
          effectiveFrom,
          effectiveTo: input.paidTerms.effectiveTo ?? null,
          adminRequestKey: input.adminRequestKey,
          enlistedTransaction: transaction,
          assumeCompanyLockHeld: true,
          initialTerms: {
            agreedAmount: input.paidTerms.agreedAmount,
            currency: input.paidTerms.currency,
            billingPeriod: input.paidTerms.billingPeriod,
            priceKind: input.paidTerms.priceKind,
            seatMin: input.paidTerms.seatMin,
            seatMax,
            billingPlanPriceId: input.paidTerms.billingPlanPriceId ?? null,
            effectiveFrom,
            effectiveTo: input.paidTerms.effectiveTo ?? null,
            contractKind,
            createdByUserId: input.actorUserId,
            adminRequestKey: input.adminRequestKey,
          },
          transactionAudit,
        });
      } else {
        await billingSubscriptionService.registerContractualTerms({
          subscriptionId: subscription.id,
          agreedAmount: input.paidTerms.agreedAmount,
          currency: input.paidTerms.currency,
          billingPeriod: input.paidTerms.billingPeriod,
          priceKind: input.paidTerms.priceKind,
          seatMin: input.paidTerms.seatMin,
          seatMax,
          effectiveFrom,
          effectiveTo: input.paidTerms.effectiveTo ?? null,
          contractKind,
          createdByUserId: input.actorUserId,
          adminRequestKey: input.adminRequestKey,
          enlistedTransaction: transaction,
          assumeCompanyLockHeld: true,
          transactionAudit,
        });
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    return billingPolicyService.getCompanyBillingPolicy(input.companyId);
  },
};