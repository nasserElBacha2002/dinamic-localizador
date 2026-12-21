import { Router } from "express";
import { companyController } from "../controllers/company.controller";
import { resolveCompanyContext, requirePermission } from "../middleware/company-context";
import { requirePlatformAdmin } from "../middleware/require-platform-admin";
import { asyncHandler } from "../middleware/async-handler";
import { validate } from "../middleware/validate";
import { commercialContractRequestSchema } from "../schemas/commercial-contract-request.schema";
import {
  companyIdParamSchema,
  companyRoleCapabilitiesParamSchema,
  updateCompanySettingsSchema,
  weeklySchedulePayloadSchema,
} from "../schemas/company.schema";
import { updateCompanyAbsenceSettingsSchema } from "../schemas/company-absence-settings.schema";
import { updateWhatsAppQuotaSettingsSchema } from "../schemas/whatsapp-quota-settings.schema";
import {
  companyLocationTypeIdParamSchema,
  createCompanyLocationTypeSchema,
  listCompanyLocationTypesQuerySchema,
  updateCompanyLocationTypeSchema,
} from "../schemas/company-location-type.schema";
import { updateCompanyModulesSchema } from "../schemas/company-module.schema";
import {
  companyAlertRecipientIdParamSchema,
  createCompanyAlertRecipientSchema,
  updateCompanyAlertRecipientSchema,
} from "../schemas/company-alert-recipient.schema";
import { companyAlertRecipientController } from "../controllers/company-alert-recipient.controller";
import {
  companyReportEmailRecipientIdParamSchema,
  createCompanyReportEmailRecipientSchema,
  updateCompanyReportEmailRecipientSchema,
} from "../schemas/company-report-email-recipient.schema";
import { companyReportEmailRecipientController } from "../controllers/company-report-email-recipient.controller";
import {
  dailyAttendanceReportController,
  triggerDailyAttendanceReportSchema,
} from "../controllers/daily-attendance-report.controller";
import {
  companyFinancialObligationParamsSchema,
  listCompanyFinancialPortalObligationsQuerySchema,
} from "../schemas/billing-financial-client.schema";
import { billingCommercialPromotionController } from "../controllers/billing-commercial-promotion.controller";
import {
  cancelPromotionAdhesionSchema,
  promotionAdhesionParamsSchema,
  recordPromotionAcceptanceSchema,
} from "../schemas/billing-commercial-promotion.schema";
import {
  adminAlertCutoverController,
  setAdminAlertDeliveryModeSchema,
} from "../controllers/admin-alert-cutover.controller";

export const companyRouter = Router();

companyRouter.get("/", asyncHandler(companyController.listForCurrentUser));

companyRouter.get(
  "/:companyId/me",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  asyncHandler(companyController.getMembership),
);

companyRouter.get(
  "/:companyId/roles/:role/capabilities",
  validate(companyRoleCapabilitiesParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("users:manage"),
  asyncHandler(companyController.getRoleCapabilities),
);

companyRouter.get(
  "/:companyId/settings",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:read"),
  asyncHandler(companyController.getSettings),
);

companyRouter.get(
  "/:companyId/commercial-workspace",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:read"),
  asyncHandler(companyController.getCommercialWorkspace),
);

companyRouter.get(
  "/:companyId/financial-portal/summary",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.getFinancialPortalSummary),
);

companyRouter.get(
  "/:companyId/financial-portal/promotion-context",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(billingCommercialPromotionController.getCompanyPromotionPortalContext),
);

companyRouter.post(
  "/:companyId/promotion-adhesions/:adhesionId/acceptance",
  validate(promotionAdhesionParamsSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  validate(recordPromotionAcceptanceSchema),
  asyncHandler(billingCommercialPromotionController.recordCompanyPromotionAcceptance),
);

companyRouter.get(
  "/:companyId/promotion-adhesions/:adhesionId/cancellation-penalty-preview",
  validate(promotionAdhesionParamsSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(billingCommercialPromotionController.previewCompanyPromotionPenaltyAsClient),
);

companyRouter.post(
  "/:companyId/promotion-adhesions/:adhesionId/cancel",
  validate(promotionAdhesionParamsSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  validate(cancelPromotionAdhesionSchema),
  asyncHandler(billingCommercialPromotionController.cancelCompanyPromotionAdhesionAsClient),
);

companyRouter.get(
  "/:companyId/financial-portal/obligations",
  validate(companyIdParamSchema, "params"),
  validate(listCompanyFinancialPortalObligationsQuerySchema, "query"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.listFinancialPortalObligations),
);

companyRouter.get(
  "/:companyId/financial-portal/obligations/:obligationId",
  validate(companyFinancialObligationParamsSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.getFinancialPortalObligationDetail),
);

companyRouter.get(
  "/:companyId/financial-portal/bank-instructions",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.getFinancialPortalBankInstructions),
);

companyRouter.post(
  "/:companyId/commercial-contract-requests",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  validate(commercialContractRequestSchema),
  asyncHandler(companyController.requestCommercialContract),
);

companyRouter.patch(
  "/:companyId/settings",
  validate(companyIdParamSchema, "params"),
  validate(updateCompanySettingsSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.updateSettings),
);

companyRouter.put(
  "/:companyId/settings/admin-alert-delivery-mode",
  validate(companyIdParamSchema, "params"),
  validate(setAdminAlertDeliveryModeSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(adminAlertCutoverController.setDeliveryMode),
);

companyRouter.get(
  "/:companyId/settings/work-schedule",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:read"),
  asyncHandler(companyController.getWorkSchedule),
);

companyRouter.put(
  "/:companyId/settings/work-schedule",
  validate(companyIdParamSchema, "params"),
  validate(weeklySchedulePayloadSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.updateWorkSchedule),
);

companyRouter.get(
  "/:companyId/settings/absences",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:read"),
  asyncHandler(companyController.getAbsenceSettings),
);

companyRouter.patch(
  "/:companyId/settings/absences",
  validate(companyIdParamSchema, "params"),
  validate(updateCompanyAbsenceSettingsSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.updateAbsenceSettings),
);

companyRouter.get(
  "/:companyId/settings/whatsapp-quotas",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:read"),
  asyncHandler(companyController.getWhatsAppQuotaSettings),
);

companyRouter.patch(
  "/:companyId/settings/whatsapp-quotas",
  validate(companyIdParamSchema, "params"),
  validate(updateWhatsAppQuotaSettingsSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.updateWhatsAppQuotaSettings),
);

companyRouter.get(
  "/:companyId/settings/location-types",
  validate(companyIdParamSchema, "params"),
  validate(listCompanyLocationTypesQuerySchema, "query"),
  resolveCompanyContext,
  requirePermission("company:read"),
  asyncHandler(companyController.listLocationTypes),
);

companyRouter.post(
  "/:companyId/settings/location-types",
  validate(companyIdParamSchema, "params"),
  validate(createCompanyLocationTypeSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.createLocationType),
);

companyRouter.patch(
  "/:companyId/settings/location-types/:locationTypeId",
  validate(companyLocationTypeIdParamSchema, "params"),
  validate(updateCompanyLocationTypeSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.updateLocationType),
);

companyRouter.delete(
  "/:companyId/settings/location-types/:locationTypeId",
  validate(companyLocationTypeIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyController.disableLocationType),
);

companyRouter.get(
  "/:companyId/modules",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:read"),
  asyncHandler(companyController.listModules),
);

companyRouter.patch(
  "/:companyId/modules",
  validate(companyIdParamSchema, "params"),
  validate(updateCompanyModulesSchema),
  resolveCompanyContext,
  asyncHandler(requirePlatformAdmin),
  asyncHandler(companyController.updateModules),
);

companyRouter.get(
  "/:companyId/company-alert-recipients",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyAlertRecipientController.list),
);

companyRouter.post(
  "/:companyId/company-alert-recipients",
  validate(companyIdParamSchema, "params"),
  validate(createCompanyAlertRecipientSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyAlertRecipientController.create),
);

companyRouter.patch(
  "/:companyId/company-alert-recipients/:recipientId",
  validate(companyAlertRecipientIdParamSchema, "params"),
  validate(updateCompanyAlertRecipientSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyAlertRecipientController.update),
);

companyRouter.delete(
  "/:companyId/company-alert-recipients/:recipientId",
  validate(companyAlertRecipientIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyAlertRecipientController.remove),
);

companyRouter.get(
  "/:companyId/company-report-email-recipients",
  validate(companyIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyReportEmailRecipientController.list),
);

companyRouter.post(
  "/:companyId/company-report-email-recipients",
  validate(companyIdParamSchema, "params"),
  validate(createCompanyReportEmailRecipientSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyReportEmailRecipientController.create),
);

companyRouter.patch(
  "/:companyId/company-report-email-recipients/:recipientId",
  validate(companyReportEmailRecipientIdParamSchema, "params"),
  validate(updateCompanyReportEmailRecipientSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyReportEmailRecipientController.update),
);

companyRouter.delete(
  "/:companyId/company-report-email-recipients/:recipientId",
  validate(companyReportEmailRecipientIdParamSchema, "params"),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(companyReportEmailRecipientController.remove),
);

companyRouter.post(
  "/:companyId/daily-attendance-reports/trigger",
  validate(companyIdParamSchema, "params"),
  validate(triggerDailyAttendanceReportSchema),
  resolveCompanyContext,
  requirePermission("company:settings:update"),
  asyncHandler(dailyAttendanceReportController.triggerManual),
);
