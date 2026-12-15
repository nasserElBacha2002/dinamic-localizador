import type { Request, Response } from "express";
import type { BillingPeriod, BillingPriceKind } from "../constants/billing-catalog";
import type { CommercialBenefitKind } from "../constants/billing-commercial-benefit";
import type {
  CreateBillingPlanBody,
  CreateBillingPlanTierBody,
  ListCommercialCatalogQuery,
  PublishBillingCatalogPriceBody,
  UpdateBillingPlanBody,
  UpdateBillingPlanTierBody,
} from "../schemas/billing-commercial-catalog.schema";
import { billingCommercialAdminService } from "../services/billing/billing-commercial-admin.service";
import { billingCommercialBenefitService } from "../services/billing/billing-commercial-benefit.service";
import { billingNegotiatedContractService } from "../services/billing/billing-negotiated-contract.service";
import { commercialSeatQuotaSettingsService } from "../services/billing/commercial-seat-quota-settings.service";
import { billingCompanyCommercialModalityAdminService } from "../services/billing/billing-company-commercial-modality-admin.service";
import { billingCompanyExemptionAdminService } from "../services/billing/billing-company-exemption-admin.service";
import { billingFinancialAdminService } from "../services/billing/billing-financial-admin.service";
import { billingFinancialSuspensionService } from "../services/billing/billing-financial-suspension.service";
import { parseStrictCommercialInstant } from "../utils/billing/commercial-instant";

const parseDate = (value: string): Date => new Date(value);

export const billingCommercialController = {
  async getCompanyCommercialContracts(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const at = req.query.at ? parseDate(String(req.query.at)) : undefined;
    const data = await billingNegotiatedContractService.getCompanyCommercialContracts(companyId, at);
    res.status(200).json({ data });
  },

  async createNegotiatedAgreement(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as {
      billingPlanId: string;
      billingPlanTierId?: string | null;
      subscriptionStatus?: "ACTIVE" | "SCHEDULED";
      effectiveFrom: string;
      effectiveTo?: string | null;
      agreedAmount: string;
      currency: string;
      billingPeriod: BillingPeriod;
      priceKind?: BillingPriceKind;
      seatMin: number;
      seatMax?: number | null;
      commercialReference?: string | null;
      adminRequestKey?: string | null;
    };

    const data = await billingNegotiatedContractService.createNegotiatedAgreement({
      companyId,
      billingPlanId: body.billingPlanId,
      billingPlanTierId: body.billingPlanTierId,
      subscriptionStatus: body.subscriptionStatus,
      effectiveFrom: parseDate(body.effectiveFrom),
      effectiveTo: body.effectiveTo ? parseDate(body.effectiveTo) : null,
      agreedAmount: body.agreedAmount,
      currency: body.currency,
      billingPeriod: body.billingPeriod,
      priceKind: body.priceKind,
      seatMin: body.seatMin,
      seatMax: body.seatMax,
      commercialReference: body.commercialReference,
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
    });

    res.status(201).json({ data });
  },

  async modifyContractualTerms(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const subscriptionId = String(req.params.subscriptionId);
    const body = req.body as {
      agreedAmount: string;
      currency: string;
      billingPeriod: BillingPeriod;
      priceKind?: BillingPriceKind;
      seatMin: number;
      seatMax?: number | null;
      effectiveFrom: string;
      effectiveTo?: string | null;
      commercialReference?: string | null;
      adminRequestKey?: string | null;
    };

    const data = await billingNegotiatedContractService.modifyContractualTerms({
      subscriptionId,
      companyId,
      agreedAmount: body.agreedAmount,
      currency: body.currency,
      billingPeriod: body.billingPeriod,
      priceKind: body.priceKind,
      seatMin: body.seatMin,
      seatMax: body.seatMax,
      effectiveFrom: parseDate(body.effectiveFrom),
      effectiveTo: body.effectiveTo ? parseDate(body.effectiveTo) : null,
      commercialReference: body.commercialReference,
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
    });

    res.status(201).json({ data });
  },

  async listCompanyCommercialBenefits(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const at = req.query.at ? new Date(String(req.query.at)) : undefined;
    const data = await billingCommercialBenefitService.listCompanyCommercialBenefits(companyId, at);
    res.status(200).json({ data });
  },

  async registerCommercialBenefit(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const subscriptionId = String(req.params.subscriptionId);
    const body = req.body as {
      benefitKind: CommercialBenefitKind;
      baseAmount?: string | null;
      discountPercent?: string | null;
      discountAmount?: string | null;
      finalAgreedAmount: string;
      currency: string;
      billingPeriod: BillingPeriod;
      seatMin: number;
      seatMax?: number | null;
      effectiveFrom: string;
      effectiveTo?: string | null;
      reason: string;
      adminRequestKey?: string | null;
    };

    const data = await billingCommercialBenefitService.registerCommercialBenefit({
      companyId,
      subscriptionId,
      benefitKind: body.benefitKind,
      baseAmount: body.baseAmount,
      discountPercent: body.discountPercent,
      discountAmount: body.discountAmount,
      finalAgreedAmount: body.finalAgreedAmount,
      currency: body.currency,
      billingPeriod: body.billingPeriod,
      seatMin: body.seatMin,
      seatMax: body.seatMax,
      effectiveFrom: parseDate(body.effectiveFrom),
      effectiveTo: body.effectiveTo ? parseDate(body.effectiveTo) : null,
      reason: body.reason,
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
    });

    res.status(201).json({ data });
  },

  async getCommercialSeatQuotaSettings(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const data = await commercialSeatQuotaSettingsService.getSettings(companyId);
    res.status(200).json({ data });
  },

  async updateCommercialSeatQuotaSettings(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const data = await commercialSeatQuotaSettingsService.updateSettings(
      companyId,
      req.auth!.userId,
      req.body,
    );
    res.status(200).json({ data });
  },

  async listCommercialCatalog(req: Request, res: Response) {
    const query = req.validatedQuery as ListCommercialCatalogQuery;
    const data = await billingCommercialAdminService.listCommercialCatalog({
      at: query.at ? parseStrictCommercialInstant(query.at) : undefined,
      activeOnly: query.activeOnly,
    });
    res.status(200).json({ data });
  },

  async createBillingPlan(req: Request, res: Response) {
    const body = req.body as CreateBillingPlanBody;
    const data = await billingCommercialAdminService.createPlan({
      ...body,
      actorUserId: req.auth!.userId,
    });
    res.status(201).json({ data });
  },

  async updateBillingPlan(req: Request, res: Response) {
    const planId = String(req.params.planId);
    const body = req.body as UpdateBillingPlanBody;
    const data = await billingCommercialAdminService.updatePlanMetadata(planId, {
      ...body,
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async createBillingPlanTier(req: Request, res: Response) {
    const planId = String(req.params.planId);
    const body = req.body as CreateBillingPlanTierBody;
    const data = await billingCommercialAdminService.createTier(planId, {
      tierCode: body.tierCode,
      displayName: body.displayName,
      seatMin: body.seatMin,
      seatMax: body.seatMax ?? null,
      sortOrder: body.sortOrder,
      isActive: body.isActive,
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
    });
    res.status(201).json({ data });
  },

  async updateBillingPlanTier(req: Request, res: Response) {
    const tierId = String(req.params.tierId);
    const body = req.body as UpdateBillingPlanTierBody;
    const data = await billingCommercialAdminService.updateTierMetadata(tierId, {
      ...body,
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async listBillingTierPriceHistory(req: Request, res: Response) {
    const tierId = String(req.params.tierId);
    const data = await billingCommercialAdminService.listTierPriceHistory(tierId);
    res.status(200).json({ data });
  },

  async getCompanyCommercialPolicy(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const data = await billingCompanyCommercialModalityAdminService.getCompanyCommercialPolicy(companyId);
    res.status(200).json({ data });
  },

  async createCompanyCommercialOnboarding(req: Request, res: Response) {
    const body = req.body as {
      company: import("../schemas/platform-company.schema").CreatePlatformCompanyInput;
      modality: import("../services/billing/billing-company-commercial-modality-admin.service").CommercialOnboardingModality;
      adminRequestKey?: string | null;
      trialEndsAt?: string | null;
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
        effectiveFrom?: string;
        effectiveTo?: string | null;
      };
      temporaryExemption?: { exemptionReason: string; expiresAt: string };
      permanentExemptionReason?: string | null;
    };

    const data = await billingCompanyCommercialModalityAdminService.createCompanyWithCommercialModality({
      company: body.company,
      modality: body.modality,
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
      trialEndsAt: body.trialEndsAt ? parseDate(body.trialEndsAt) : null,
      subscription: body.subscription
        ? {
            ...body.subscription,
            effectiveFrom: body.subscription.effectiveFrom
              ? parseDate(body.subscription.effectiveFrom)
              : undefined,
            effectiveTo: body.subscription.effectiveTo
              ? parseDate(body.subscription.effectiveTo)
              : null,
          }
        : undefined,
      temporaryExemption: body.temporaryExemption
        ? {
            exemptionReason: body.temporaryExemption.exemptionReason,
            expiresAt: parseDate(body.temporaryExemption.expiresAt),
          }
        : undefined,
      permanentExemptionReason: body.permanentExemptionReason,
    });
    res.status(201).json({ data });
  },

  async extendCompanyTrial(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as { newTrialEndsAt: string; adminRequestKey?: string | null };
    const data = await billingCompanyCommercialModalityAdminService.extendTrial({
      companyId,
      newTrialEndsAt: parseDate(body.newTrialEndsAt),
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
    });
    res.status(201).json({ data });
  },

  async convertCompanyTrial(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as {
      target: "STANDARD" | "CUSTOM" | "EXEMPTION_TEMP" | "EXEMPTION_PERM";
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
        effectiveFrom?: string;
        effectiveTo?: string | null;
      };
      temporaryExemption?: { exemptionReason: string; expiresAt: string };
      permanentExemptionReason?: string | null;
    };

    const data = await billingCompanyCommercialModalityAdminService.convertTrial({
      companyId,
      target: body.target,
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
      paidTerms: body.paidTerms
        ? {
            ...body.paidTerms,
            effectiveFrom: body.paidTerms.effectiveFrom
              ? parseDate(body.paidTerms.effectiveFrom)
              : undefined,
            effectiveTo: body.paidTerms.effectiveTo ? parseDate(body.paidTerms.effectiveTo) : null,
          }
        : undefined,
      temporaryExemption: body.temporaryExemption
        ? {
            exemptionReason: body.temporaryExemption.exemptionReason,
            expiresAt: parseDate(body.temporaryExemption.expiresAt),
          }
        : undefined,
      permanentExemptionReason: body.permanentExemptionReason,
    });
    res.status(200).json({ data });
  },

  async grantPermanentCompanyExemption(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as { exemptionReason: string };
    const data = await billingCompanyExemptionAdminService.grantPermanentExemption({
      companyId,
      exemptionReason: body.exemptionReason,
      actorUserId: req.auth!.userId,
    });
    res.status(201).json({ data });
  },

  async grantTemporaryCompanyExemption(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as { exemptionReason: string; expiresAt: string };
    const data = await billingCompanyExemptionAdminService.grantTemporaryExemption({
      companyId,
      exemptionReason: body.exemptionReason,
      expiresAt: parseDate(body.expiresAt),
      actorUserId: req.auth!.userId,
    });
    res.status(201).json({ data });
  },

  async extendTemporaryCompanyExemption(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as { exemptionReason: string; expiresAt: string };
    const data = await billingCompanyExemptionAdminService.extendTemporaryExemption({
      companyId,
      exemptionReason: body.exemptionReason,
      expiresAt: parseDate(body.expiresAt),
      actorUserId: req.auth!.userId,
    });
    res.status(201).json({ data });
  },

  async revokeTemporaryCompanyExemption(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = (req.body ?? {}) as { at?: string };
    const data = await billingCompanyExemptionAdminService.revokeTemporaryExemption({
      companyId,
      actorUserId: req.auth!.userId,
      at: body.at ? parseDate(body.at) : undefined,
    });
    res.status(200).json({ data });
  },

  async revokePermanentCompanyExemption(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as { revocationReason: string; adminRequestKey?: string | null };
    const adminRequestIdempotencyDigest = body.adminRequestKey
      ? (await import("node:crypto")).createHash("sha256").update(
          JSON.stringify({
            kind: "COMMERCIAL_EXEMPTION_REVOKE_PERM",
            companyId: companyId.toUpperCase(),
            adminRequestKey: body.adminRequestKey.trim(),
            revocationReason: body.revocationReason.trim(),
          }),
        ).digest("hex")
      : null;
    const data = await billingCompanyExemptionAdminService.revokePermanentExemption({
      companyId,
      revocationReason: body.revocationReason,
      actorUserId: req.auth!.userId,
      adminRequestIdempotencyDigest,
    });
    res.status(200).json({ data });
  },

  async listFinancialObligations(req: Request, res: Response) {
    const query = req.query as {
      companyId?: string;
      currency?: string;
      status?: string;
      dueAtFrom?: string;
      dueAtTo?: string;
      limit?: string;
      offset?: string;
    };
    const data = await billingFinancialAdminService.listFinancialObligations({
      companyId: query.companyId,
      currency: query.currency,
      status: query.status,
      dueAtFrom: query.dueAtFrom ? parseStrictCommercialInstant(query.dueAtFrom) : undefined,
      dueAtTo: query.dueAtTo ? parseStrictCommercialInstant(query.dueAtTo) : undefined,
      limit: query.limit ? Number(query.limit) : undefined,
      offset: query.offset ? Number(query.offset) : undefined,
    });
    res.status(200).json({ data });
  },

  async listCompanyFinancialObligations(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const query = req.query as {
      currency?: string;
      status?: string;
      dueAtFrom?: string;
      dueAtTo?: string;
      limit?: string;
      offset?: string;
    };
    const data = await billingFinancialAdminService.listFinancialObligations({
      companyId,
      currency: query.currency,
      status: query.status,
      dueAtFrom: query.dueAtFrom ? parseStrictCommercialInstant(query.dueAtFrom) : undefined,
      dueAtTo: query.dueAtTo ? parseStrictCommercialInstant(query.dueAtTo) : undefined,
      limit: query.limit ? Number(query.limit) : undefined,
      offset: query.offset ? Number(query.offset) : undefined,
    });
    res.status(200).json({ data });
  },

  async getCompanyFinancialSummary(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const data = await billingFinancialAdminService.getCompanyFinancialSummary({ companyId });
    res.status(200).json({ data });
  },

  async getFinancialObligationDetail(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const obligationId = String(req.params.obligationId);
    const data = await billingFinancialAdminService.getFinancialObligationDetail({
      companyId,
      obligationId,
    });
    res.status(200).json({ data });
  },

  async registerFinancialPayment(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const obligationId = String(req.params.obligationId);
    const body = req.body as {
      amount: string;
      currency: string;
      effectiveAt: string;
      bankTransferReference?: string | null;
      notes?: string | null;
      idempotencyKey: string;
    };
    const data = await billingFinancialAdminService.registerPayment({
      companyId,
      obligationId,
      amount: body.amount,
      currency: body.currency,
      effectiveAt: parseStrictCommercialInstant(body.effectiveAt),
      bankTransferReference: body.bankTransferReference,
      notes: body.notes,
      idempotencyKey: body.idempotencyKey,
      actorUserId: req.auth!.userId,
    });
    res.status(201).json({ data });
  },

  async registerFinancialReversal(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const obligationId = String(req.params.obligationId);
    const paymentMovementId = String(req.params.paymentMovementId);
    const body = req.body as {
      reversalReason: string;
      idempotencyKey: string;
    };
    const data = await billingFinancialAdminService.registerReversal({
      companyId,
      obligationId,
      paymentMovementId,
      reversalReason: body.reversalReason,
      idempotencyKey: body.idempotencyKey,
      actorUserId: req.auth!.userId,
    });
    res.status(201).json({ data });
  },

  async publishBillingCatalogPrice(req: Request, res: Response) {
    const tierId = String(req.params.tierId);
    const body = req.body as PublishBillingCatalogPriceBody;
    const data = await billingCommercialAdminService.publishCatalogPriceVersion({
      billingPlanTierId: tierId,
      amount: body.amount,
      currency: body.currency,
      billingPeriod: body.billingPeriod,
      priceKind: body.priceKind,
      effectiveFrom: parseStrictCommercialInstant(body.effectiveFrom),
      effectiveTo: body.effectiveTo ? parseStrictCommercialInstant(body.effectiveTo) : null,
      actorUserId: req.auth!.userId,
      adminRequestKey: body.adminRequestKey,
    });
    res.status(201).json({ data });
  },

  async listCompanyFinancialSuspensions(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const data = await billingFinancialSuspensionService.listCompanySuspensionHistory(companyId);
    res.status(200).json({ data });
  },
};