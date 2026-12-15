import type { Request, Response } from "express";
import {
  buildRoleCapabilities,
  isCompanyRole,
} from "../constants/company-permission-catalog";
import { companyModuleService } from "../services/companies/company-module.service";
import { companyService } from "../services/companies/company.service";
import { companyUserService } from "../services/companies/company-user.service";
import { platformAdminService } from "../services/companies/platform-admin.service";
import { commercialContractRequestService } from "../services/billing/commercial-contract-request.service";
import { commercialWorkspaceService } from "../services/billing/commercial-workspace.service";
import { billingFinancialClientService } from "../services/billing/billing-financial-client.service";
import { whatsappQuotaSettingsService } from "../services/whatsapp/whatsapp-quota-settings.service";
import { userRepository } from "../repositories/identity/user.repository";
import { toCompanyModuleListItem } from "./lean-list-dto/list-projections";
import { requireRequestCompanyId } from "../utils/request-company";

export const companyController = {
  async listForCurrentUser(req: Request, res: Response) {
    const user = await userRepository.findById(req.auth!.userId);
    if (!user) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Usuario no válido." } });
      return;
    }

    const companies = await companyService.listForUser(
      req.auth!.userId,
      platformAdminService.isPlatformAdmin(user),
    );
    res.status(200).json({ data: companies });
  },

  async getSettings(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const settings = await companyService.getSettings(companyId);
    res.status(200).json({ data: settings });
  },

  async updateSettings(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const settings = await companyService.updateSettings(
      companyId,
      req.companyRole!,
      req.body,
    );
    res.status(200).json({ data: settings });
  },

  async getWorkSchedule(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const schedule = await companyService.getWorkSchedule(companyId);
    res.status(200).json({ data: schedule });
  },

  async updateWorkSchedule(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const schedule = await companyService.updateWorkSchedule(
      companyId,
      req.companyRole!,
      req.body,
    );
    res.status(200).json({ data: schedule });
  },

  async getAbsenceSettings(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const settings = await companyService.getAbsenceSettings(companyId);
    res.status(200).json({ data: settings });
  },

  async updateAbsenceSettings(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const settings = await companyService.updateAbsenceSettings(
      companyId,
      req.companyRole!,
      req.body,
    );
    res.status(200).json({ data: settings });
  },

  async getWhatsAppQuotaSettings(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const settings = await whatsappQuotaSettingsService.getSettings(companyId);
    res.status(200).json({ data: settings });
  },

  async updateWhatsAppQuotaSettings(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const settings = await whatsappQuotaSettingsService.updateSettings(
      companyId,
      req.companyRole!,
      req.auth!.userId,
      req.body,
    );
    res.status(200).json({ data: settings });
  },

  async listLocationTypes(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const activeOnly = req.query.activeOnly === "true";
    const locationTypes = await companyService.listLocationTypes(companyId, activeOnly);
    res.status(200).json({ data: locationTypes });
  },

  async createLocationType(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const locationType = await companyService.createLocationType(
      companyId,
      req.companyRole!,
      req.body,
    );
    res.status(201).json({ data: locationType });
  },

  async updateLocationType(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const locationType = await companyService.updateLocationType(
      companyId,
      req.companyRole!,
      String(req.params.locationTypeId),
      req.body,
    );
    res.status(200).json({ data: locationType });
  },

  async disableLocationType(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const locationType = await companyService.disableLocationType(
      companyId,
      req.companyRole!,
      String(req.params.locationTypeId),
    );
    res.status(200).json({ data: locationType });
  },

  async getMembership(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const capabilities = companyUserService.resolveRoleCapabilities(
      req.companyRole,
      Boolean(req.isPlatformAdmin),
    );
    res.status(200).json({
      data: {
        companyId,
        companyName: req.company!.name,
        role: req.companyRole,
        isPlatformAdmin: Boolean(req.isPlatformAdmin),
        permissions: Array.from(req.permissions ?? []),
        assignableRoles: capabilities.assignableRoles,
        invitableRoles: capabilities.invitableRoles,
      },
    });
  },

  async getRoleCapabilities(req: Request, res: Response) {
    requireRequestCompanyId(req);
    const roleParam = String(req.params.role ?? "").trim().toUpperCase();
    if (!isCompanyRole(roleParam)) {
      res.status(404).json({
        error: {
          code: "ROLE_NOT_FOUND",
          message: "No se encontró el rol solicitado.",
        },
      });
      return;
    }

    res.status(200).json({ data: buildRoleCapabilities(roleParam) });
  },

  async listModules(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const modules = await companyModuleService.listModules(companyId);
    res.status(200).json({ data: modules.map(toCompanyModuleListItem) });
  },

  async updateModules(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const modules = await companyModuleService.updateModules(
      companyId,
      Boolean(req.isPlatformAdmin),
      req.body,
    );
    res.status(200).json({ data: modules });
  },

  async getCommercialWorkspace(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const includeFinancialDebtAlert = req.permissions?.has("company:settings:update") ?? false;
    const includeFinancialSuspensionAmounts =
      req.permissions?.has("company:settings:update") ?? false;
    const data = await commercialWorkspaceService.getCompanyCommercialWorkspace(companyId, {
      includeFinancialDebtAlert,
      includeFinancialSuspensionAmounts,
    });
    res.status(200).json({ data });
  },

  async getFinancialPortalSummary(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const data = await billingFinancialClientService.getCompanySummary({ companyId });
    res.status(200).json({ data });
  },

  async listFinancialPortalObligations(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const query = req.query as {
      currency?: string;
      status?: string;
      dueAtFrom?: string;
      dueAtTo?: string;
      limit?: string;
      offset?: string;
    };
    const data = await billingFinancialClientService.listObligations({
      companyId,
      currency: query.currency,
      status: query.status,
      dueAtFrom: query.dueAtFrom,
      dueAtTo: query.dueAtTo,
      limit: query.limit ? Number(query.limit) : undefined,
      offset: query.offset ? Number(query.offset) : undefined,
    });
    res.status(200).json({ data });
  },

  async getFinancialPortalObligationDetail(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const obligationId = String(req.params.obligationId);
    const data = await billingFinancialClientService.getObligationDetail({
      companyId,
      obligationId,
    });
    res.status(200).json({ data });
  },

  async getFinancialPortalBankInstructions(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const currency =
      typeof req.query.currency === "string" && req.query.currency.trim().length === 3
        ? req.query.currency.trim().toUpperCase()
        : undefined;
    const data = await billingFinancialClientService.getBankInstructionsForCompany(
      companyId,
      currency,
    );
    res.status(200).json({ data });
  },

  async requestCommercialContract(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const data = await commercialContractRequestService.submit({
      companyId,
      actorUserId: req.auth!.userId,
      message: req.body.message,
    });
    res.status(200).json({ data });
  },
};
