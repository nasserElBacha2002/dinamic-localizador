import { Router } from "express";
import { absenceBalanceController } from "../controllers/absence-balance.controller";
import { employeeController } from "../controllers/employee.controller";
import { asyncHandler } from "../middleware/async-handler";
import { requireAnyPermission, requirePermission } from "../middleware/company-context";
import { validate } from "../middleware/validate";
import {
  absenceBalanceYearQuerySchema,
  adjustEmployeeAbsenceBalanceSchema,
  employeeAbsenceBalanceMovementParamsSchema,
  employeeAbsenceBalanceParamsSchema,
  employeeIdRouteParamSchema,
  listAbsenceBalanceMovementsQuerySchema,
  reverseAbsenceBalanceMovementSchema,
  upsertEmployeeAbsenceBalanceSchema,
} from "../schemas/absence-balance.schema";
import {
  createEmployeeSchema,
  deactivateEmployeeSchema,
  employeeIdParamSchema,
  replaceEmployeeClientsSchema,
  employeeOperationsSummaryQuerySchema,
  listEmployeeOperationsQuerySchema,
  listEmployeesQuerySchema,
  updateEmployeeSchema,
} from "../schemas/employee.schema";
import {
  inviteOperationalAccessSchema,
  linkOperationalAccessSchema,
} from "../schemas/employee-operational-access.schema";

export const employeeRouter = Router();

employeeRouter.post(
  "/",
  requirePermission("employees:manage"),
  validate(createEmployeeSchema),
  asyncHandler(employeeController.create),
);
employeeRouter.get(
  "/:id/clients",
  requirePermission("employees:read"),
  validate(employeeIdParamSchema, "params"),
  asyncHandler(employeeController.listClients),
);
employeeRouter.put(
  "/:id/clients",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  validate(replaceEmployeeClientsSchema),
  asyncHandler(employeeController.replaceClients),
);
employeeRouter.get(
  "/",
  requirePermission("employees:read"),
  validate(listEmployeesQuerySchema, "query"),
  asyncHandler(employeeController.list),
);
employeeRouter.get(
  "/:employeeId/absence-balances",
  requirePermission("absences:read"),
  validate(employeeIdRouteParamSchema, "params"),
  validate(absenceBalanceYearQuerySchema, "query"),
  asyncHandler(absenceBalanceController.listByEmployee),
);
employeeRouter.put(
  "/:employeeId/absence-balances/:absenceTypeId",
  requirePermission("absences:balance:update"),
  validate(employeeAbsenceBalanceParamsSchema, "params"),
  validate(upsertEmployeeAbsenceBalanceSchema),
  asyncHandler(absenceBalanceController.upsert),
);
employeeRouter.get(
  "/:employeeId/absence-balances/:absenceTypeId/movements",
  requirePermission("absences:read"),
  validate(employeeAbsenceBalanceParamsSchema, "params"),
  validate(listAbsenceBalanceMovementsQuerySchema, "query"),
  asyncHandler(absenceBalanceController.listMovements),
);
employeeRouter.post(
  "/:employeeId/absence-balances/:absenceTypeId/adjustments",
  requirePermission("absences:balance:update"),
  validate(employeeAbsenceBalanceParamsSchema, "params"),
  validate(adjustEmployeeAbsenceBalanceSchema),
  asyncHandler(absenceBalanceController.adjust),
);
employeeRouter.post(
  "/:employeeId/absence-balances/:absenceTypeId/movements/:movementId/reversal",
  requirePermission("absences:balance:update"),
  validate(employeeAbsenceBalanceMovementParamsSchema, "params"),
  validate(reverseAbsenceBalanceMovementSchema),
  asyncHandler(absenceBalanceController.reverse),
);
employeeRouter.get(
  "/:id/deactivation-impact",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  asyncHandler(employeeController.getDeactivationImpact),
);
employeeRouter.get(
  "/:id/operational-availability",
  requireAnyPermission("employees:read", "operations:teams:manage"),
  validate(employeeIdParamSchema, "params"),
  asyncHandler(employeeController.getOperationalAvailability),
);
employeeRouter.get(
  "/:id/operations/summary",
  requireAnyPermission("employees:read", "operations:teams:manage"),
  requireAnyPermission("operations:read", "operations:manage", "operations:teams:manage"),
  validate(employeeIdParamSchema, "params"),
  validate(employeeOperationsSummaryQuerySchema, "query"),
  asyncHandler(employeeController.operationsSummary),
);
employeeRouter.get(
  "/:id/operations",
  requireAnyPermission("employees:read", "operations:teams:manage"),
  requireAnyPermission("operations:read", "operations:manage", "operations:teams:manage"),
  validate(employeeIdParamSchema, "params"),
  validate(listEmployeeOperationsQuerySchema, "query"),
  asyncHandler(employeeController.listOperations),
);
employeeRouter.post(
  "/:id/deactivate",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  validate(deactivateEmployeeSchema),
  asyncHandler(employeeController.deactivate),
);
employeeRouter.get(
  "/:id/operational-access",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  asyncHandler(employeeController.getOperationalAccess),
);
employeeRouter.post(
  "/:id/operational-access/link",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  validate(linkOperationalAccessSchema),
  asyncHandler(employeeController.linkOperationalAccess),
);
employeeRouter.post(
  "/:id/operational-access/invite",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  validate(inviteOperationalAccessSchema),
  asyncHandler(employeeController.inviteOperationalAccess),
);
employeeRouter.delete(
  "/:id/operational-access",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  asyncHandler(employeeController.revokeOperationalAccess),
);
employeeRouter.get(
  "/:id",
  requirePermission("employees:read"),
  validate(employeeIdParamSchema, "params"),
  asyncHandler(employeeController.getById),
);
employeeRouter.put(
  "/:id",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  validate(updateEmployeeSchema),
  asyncHandler(employeeController.update),
);
employeeRouter.delete(
  "/:id",
  requirePermission("employees:manage"),
  validate(employeeIdParamSchema, "params"),
  asyncHandler(employeeController.deactivateLegacy),
);
