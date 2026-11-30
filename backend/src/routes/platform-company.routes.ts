import { Router } from "express";
import { platformCompanyController } from "../controllers/platform-company.controller";
import { asyncHandler } from "../middleware/async-handler";
import { requirePlatformAdmin } from "../middleware/require-platform-admin";
import { validate } from "../middleware/validate";
import { createPlatformCompanySchema } from "../schemas/platform-company.schema";
import { platformCompanyLookupQuerySchema } from "../schemas/platform-company-lookup.schema";
import {
  companyIdParamsSchema,
  deactivatePlatformCompanySchema,
} from "../schemas/platform-company-lifecycle.schema";
import { payrollQueryReconciliationController } from "../controllers/payroll-query-reconciliation.controller";
import {
  payrollQueryDeliveryParamsSchema,
  reconcilePayrollQueryDeliverySchema,
} from "../schemas/payroll-query-reconciliation.schema";

export const platformCompanyRouter = Router();

platformCompanyRouter.use(asyncHandler(requirePlatformAdmin));

platformCompanyRouter.get("/companies", asyncHandler(platformCompanyController.listCompanies));

platformCompanyRouter.get(
  "/companies/lookups",
  validate(platformCompanyLookupQuerySchema, "query"),
  asyncHandler(platformCompanyController.listCompanyLookups),
);

platformCompanyRouter.post(
  "/companies",
  validate(createPlatformCompanySchema),
  asyncHandler(platformCompanyController.createCompany),
);

platformCompanyRouter.post(
  "/companies/:companyId/deactivate",
  validate(companyIdParamsSchema, "params"),
  validate(deactivatePlatformCompanySchema),
  asyncHandler(platformCompanyController.deactivateCompany),
);

platformCompanyRouter.post(
  "/companies/:companyId/reactivate",
  validate(companyIdParamsSchema, "params"),
  asyncHandler(platformCompanyController.reactivateCompany),
);

platformCompanyRouter.get(
  "/companies/:companyId/deletion-status",
  validate(companyIdParamsSchema, "params"),
  asyncHandler(platformCompanyController.getDeletionStatus),
);

platformCompanyRouter.get(
  "/companies/:companyId/whatsapp/payroll-query-deliveries/reconciliation-required",
  validate(companyIdParamsSchema, "params"),
  asyncHandler(payrollQueryReconciliationController.list),
);

platformCompanyRouter.post(
  "/companies/:companyId/whatsapp/payroll-query-deliveries/:deliveryId/reconcile",
  validate(payrollQueryDeliveryParamsSchema, "params"),
  validate(reconcilePayrollQueryDeliverySchema),
  asyncHandler(payrollQueryReconciliationController.reconcile),
);
