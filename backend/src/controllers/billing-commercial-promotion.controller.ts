import type { Request, Response } from "express";
import type {
  CancelPromotionAdhesionBody,
  CreatePromotionAdhesionBody,
  CreatePromotionBody,
  ListBillingFxQuotesQuery,
  ListCompanyPromotionAdhesionsQuery,
  ListPromotionsQuery,
  ReconcilePromotionAdhesionQuery,
  RecordPromotionAcceptanceBody,
  RegisterBillingFxQuoteBody,
  UpdatePromotionDraftBody,
} from "../schemas/billing-commercial-promotion.schema";
import { billingCommercialPromotionService } from "../services/billing/billing-commercial-promotion.service";
import { billingCommercialPromotionReconciliationService } from "../services/billing/billing-commercial-promotion-reconciliation.service";
import { billingCommercialPromotionHttpService } from "../services/billing/billing-commercial-promotion-http.service";
import { billingCommercialPromotionClientService } from "../services/billing/billing-commercial-promotion-client.service";
import { billingFxQuoteService } from "../services/billing/billing-fx-quote.service";
import { billingFxQuoteRepository } from "../repositories/billing/billing-fx-quote.repository";

export const billingCommercialPromotionController = {
  async listPromotions(req: Request, res: Response) {
    const query = req.validatedQuery as ListPromotionsQuery;
    const data = await billingCommercialPromotionHttpService.listAdminPromotions({
      status: query.status,
      limit: query.limit,
      offset: query.offset,
    });
    res.status(200).json({ data });
  },

  async createPromotion(req: Request, res: Response) {
    const body = req.body as CreatePromotionBody;
    const data = await billingCommercialPromotionService.createPromotion({
      ...body,
      actorUserId: req.auth!.userId,
    });
    res.status(201).json({ data });
  },

  async getPromotion(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.getPromotion(String(req.params.promotionId));
    res.status(200).json({ data });
  },

  async updatePromotionDraft(req: Request, res: Response) {
    const body = req.body as UpdatePromotionDraftBody;
    const data = await billingCommercialPromotionService.updateDraft({
      promotionId: String(req.params.promotionId),
      ...body,
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async listPromotionEvents(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.listPromotionEvents(String(req.params.promotionId));
    res.status(200).json({ data });
  },

  async setPromotionPublicWebsite(req: Request, res: Response) {
    const body = req.body as { enabled: boolean };
    const data = await billingCommercialPromotionService.setPublicWebsiteEnabled({
      promotionId: String(req.params.promotionId),
      enabled: body.enabled,
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async publishPromotion(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.publishPromotion({
      promotionId: String(req.params.promotionId),
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async pausePromotion(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.pausePromotion({
      promotionId: String(req.params.promotionId),
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async resumePromotion(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.resumePromotion({
      promotionId: String(req.params.promotionId),
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async expirePromotion(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.expirePromotion({
      promotionId: String(req.params.promotionId),
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async archivePromotion(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.archivePromotion({
      promotionId: String(req.params.promotionId),
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async listCompanyPromotionAdhesions(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const query = req.validatedQuery as ListCompanyPromotionAdhesionsQuery;
    const data = await billingCommercialPromotionHttpService.listCompanyAdhesions({
      companyId,
      limit: query.limit,
      offset: query.offset,
    });
    res.status(200).json({ data });
  },

  async getCompanyPromotionAdhesion(req: Request, res: Response) {
    const data = await billingCommercialPromotionHttpService.getCompanyAdhesionView({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
    });
    res.status(200).json({ data });
  },

  async createCompanyPromotionAdhesion(req: Request, res: Response) {
    const companyId = String(req.params.companyId);
    const body = req.body as CreatePromotionAdhesionBody;
    const result = await billingCommercialPromotionService.createAdhesion({
      companyId,
      promotionId: body.promotionId,
      billingSubscriptionId: body.billingSubscriptionId,
      effectiveStartOn: body.effectiveStartOn,
      actorUserId: req.auth!.userId,
      idempotencyKey: body.idempotencyKey,
    });
    res.status(result.idempotentReplay ? 200 : 201).json({ data: result });
  },

  async listCompanyPromotionAdhesionEvents(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.listAdhesionEvents({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
    });
    res.status(200).json({ data });
  },

  async reconcileCompanyPromotionAdhesion(req: Request, res: Response) {
    const query = req.validatedQuery as ReconcilePromotionAdhesionQuery;
    const data = await billingCommercialPromotionReconciliationService.reconcileAdhesion({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
      actorUserId: req.auth!.userId,
      dryRun: query.dryRun,
      asPlatformAdmin: Boolean(req.isPlatformAdmin),
    });
    res.status(200).json({ data });
  },

  async previewCompanyPromotionPenalty(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.previewCancellationPenalty({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
      actorUserId: req.auth!.userId,
      asPlatformAdmin: Boolean(req.isPlatformAdmin),
    });
    res.status(200).json({ data });
  },

  async cancelCompanyPromotionAdhesion(req: Request, res: Response) {
    const body = req.body as CancelPromotionAdhesionBody;
    const result = await billingCommercialPromotionService.cancelAdhesion({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
      actorUserId: req.auth!.userId,
      idempotencyKey: body.idempotencyKey,
      reason: body.reason,
      asPlatformAdmin: Boolean(req.isPlatformAdmin),
    });
    res.status(result.idempotentReplay ? 200 : 200).json({ data: result });
  },

  async getCompanyPromotionPeriodEconomics(req: Request, res: Response) {
    const query = req.validatedQuery as { contractPeriodStartOn?: string };
    const data = await billingCommercialPromotionHttpService.resolvePeriodEconomics({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
      contractPeriodStartOn: query.contractPeriodStartOn,
    });
    res.status(200).json({ data });
  },

  async listFxQuotes(req: Request, res: Response) {
    const query = req.validatedQuery as ListBillingFxQuotesQuery;
    const data = await billingFxQuoteRepository.listForAdmin({
      fromCurrency: query.fromCurrency,
      toCurrency: query.toCurrency,
      limit: query.limit ?? 25,
      offset: query.offset ?? 0,
    });
    res.status(200).json({ data });
  },

  async registerFxQuote(req: Request, res: Response) {
    const body = req.body as RegisterBillingFxQuoteBody;
    const data = await billingFxQuoteService.registerAdminQuote({
      fromCurrency: body.fromCurrency,
      toCurrency: body.toCurrency,
      rate: body.rate,
      source: body.source ?? "MANUAL",
      effectiveAt: new Date(body.effectiveAt),
      createdByUserId: req.auth!.userId,
      adjustmentReason: body.adjustmentReason,
    });
    res.status(201).json({ data });
  },

  async getCompanyPromotionPortalContext(req: Request, res: Response) {
    const data = await billingCommercialPromotionClientService.getPortalContext(
      String(req.params.companyId),
    );
    res.status(200).json({ data });
  },

  async recordCompanyPromotionAcceptance(req: Request, res: Response) {
    const body = req.body as RecordPromotionAcceptanceBody;
    const companyId = String(req.params.companyId);
    const adhesionId = String(req.params.adhesionId);
    const result = await billingCommercialPromotionService.recordAcceptance({
      companyId,
      adhesionId,
      acceptedByUserId: req.auth!.userId,
      idempotencyKey: body.idempotencyKey,
      termsVersion: body.termsVersion,
      conditionsDigest: body.conditionsDigest,
    });
    res.status(result.idempotentReplay ? 200 : 201).json({ data: result });
  },

  async previewCompanyPromotionPenaltyAsClient(req: Request, res: Response) {
    const data = await billingCommercialPromotionService.previewCancellationPenalty({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
      actorUserId: req.auth!.userId,
    });
    res.status(200).json({ data });
  },

  async cancelCompanyPromotionAdhesionAsClient(req: Request, res: Response) {
    const body = req.body as CancelPromotionAdhesionBody;
    const result = await billingCommercialPromotionService.requestClientCancellation({
      companyId: String(req.params.companyId),
      adhesionId: String(req.params.adhesionId),
      actorUserId: req.auth!.userId,
      idempotencyKey: body.idempotencyKey,
      reason: body.reason,
    });
    res.status(200).json({ data: result });
  },
};