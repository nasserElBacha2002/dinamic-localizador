import type { BillingCommercialPromotionStatus } from "../../constants/billing-commercial-promotion";
import { billingCommercialPromotionRepository } from "../../repositories/billing/billing-commercial-promotion.repository";
import { billingCommercialPromotionAdhesionRepository } from "../../repositories/billing/billing-commercial-promotion-adhesion.repository";
import type {
  BillingCommercialPromotionAdhesionView,
  BillingCommercialPromotionDetails,
} from "../../types/billing-commercial-promotion";
import { billingCommercialPromotionService } from "./billing-commercial-promotion.service";
import { billingCommercialPromotionFinancialService } from "./billing-commercial-promotion-financial.service";
import { formatCivilDate, parseCivilDate } from "../../utils/billing/billing-commercial-promotion-calendar";

export type BillingCommercialPromotionListItem = BillingCommercialPromotionDetails & {
  adhesionCount: number;
};

export type BillingCommercialPromotionAdhesionListItem = {
  adhesionId: string;
  promotionId: string;
  promotionCode: string;
  promotionDisplayName: string;
  status: string;
  effectiveStartOn: string;
  calendarEndsOn: string;
  termsVersion: string;
  updatedAt: string;
};

export const billingCommercialPromotionHttpService = {
  async listAdminPromotions(input: {
    status?: BillingCommercialPromotionStatus;
    limit?: number;
    offset?: number;
  }): Promise<{ items: BillingCommercialPromotionListItem[]; total: number; limit: number; offset: number }> {
    const limit = input.limit ?? 25;
    const offset = input.offset ?? 0;
    const page = await billingCommercialPromotionRepository.listForAdmin({
      status: input.status,
      limit,
      offset,
    });
    const items: BillingCommercialPromotionListItem[] = [];
    for (const row of page.rows) {
      const stages = await billingCommercialPromotionRepository.listStages(row.id);
      const adhesionCount = await billingCommercialPromotionRepository.countAdhesionsReadOnly(row.id);
      items.push({ ...row, stages, adhesionCount });
    }
    return { items, total: page.total, limit, offset };
  },

  async listCompanyAdhesions(input: {
    companyId: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: BillingCommercialPromotionAdhesionListItem[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const limit = input.limit ?? 25;
    const offset = input.offset ?? 0;
    const page = await billingCommercialPromotionAdhesionRepository.listByCompany(input.companyId, {
      limit,
      offset,
    });
    const items: BillingCommercialPromotionAdhesionListItem[] = [];
    for (const adhesion of page.rows) {
      const promotion = await billingCommercialPromotionRepository.findById(adhesion.promotionId);
      items.push({
        adhesionId: adhesion.id,
        promotionId: adhesion.promotionId,
        promotionCode: promotion?.promotionCode ?? adhesion.promotionId,
        promotionDisplayName: promotion?.displayName ?? "Promoción",
        status: adhesion.status,
        effectiveStartOn: adhesion.effectiveStartOn,
        calendarEndsOn: adhesion.calendarEndsOn,
        termsVersion: adhesion.termsVersion,
        updatedAt: adhesion.updatedAt,
      });
    }
    return { items, total: page.total, limit, offset };
  },

  async getCompanyAdhesionView(input: {
    companyId: string;
    adhesionId: string;
    referenceNow?: Date;
  }): Promise<BillingCommercialPromotionAdhesionView> {
    return billingCommercialPromotionService.getAdhesion(input);
  },

  async getPrimaryCompanyAdhesionView(input: {
    companyId: string;
    referenceNow?: Date;
  }): Promise<BillingCommercialPromotionAdhesionView | null> {
    const latest = await billingCommercialPromotionAdhesionRepository.findLatestForCompany(input.companyId);
    if (!latest) {
      return null;
    }
    if (latest.status === "CANCELLED" || latest.status === "COMPLETED") {
      return null;
    }
    return billingCommercialPromotionService.getAdhesion({
      companyId: input.companyId,
      adhesionId: latest.id,
      referenceNow: input.referenceNow,
    });
  },

  async resolvePeriodEconomics(input: {
    companyId: string;
    adhesionId: string;
    contractPeriodStartOn?: string;
  }) {
    const contractPeriodStartOn =
      input.contractPeriodStartOn ??
      formatCivilDate(parseCivilDate(new Date().toISOString().slice(0, 10)));
    return billingCommercialPromotionFinancialService.resolveAdhesionPeriodEconomics({
      companyId: input.companyId,
      adhesionId: input.adhesionId,
      contractPeriodStartOn,
    });
  },
};