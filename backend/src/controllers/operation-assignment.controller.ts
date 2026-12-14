import type { Request, Response } from "express";
import { operationAssignmentService } from "../services/operations/operation-assignment.service";
import { toOperationEmployeeAssignmentListItem } from "./lean-list-dto/operational-list-projections";
import { requireRequestCompanyId } from "../utils/request-company";

export const operationAssignmentController = {
  async assignEmployee(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const assignment = await operationAssignmentService.assignEmployee(
      companyId,
      String(req.params.operationId),
      req.body.employeeId,
      {
        validFrom: req.body.validFrom,
        validUntil: req.body.validUntil,
        operationShiftId: req.body.operationShiftId,
        asCoverage: req.body.asCoverage,
        replacedAssignmentId: req.body.replacedAssignmentId,
        replacedEmployeeId: req.body.replacedEmployeeId,
        coverageReason: req.body.coverageReason,
        employeeWorkdayId: req.body.employeeWorkdayId,
        absenceRequestId: req.body.absenceRequestId,
        absenceConflictId: req.body.absenceConflictId,
        coverageCommandId: req.body.coverageCommandId,
      },
      req.auth?.userId ?? null,
    );
    res.status(201).json({ data: assignment });
  },

  async assignEmployeesBatch(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const result = await operationAssignmentService.assignEmployeesBatch(
      companyId,
      String(req.params.operationId),
      req.body.employeeIds,
      {
        validFrom: req.body.validFrom,
        validUntil: req.body.validUntil,
        operationShiftId: req.body.operationShiftId,
      },
      req.auth?.userId ?? null,
    );
    res.status(200).json({ data: result });
  },

  async listAssignmentPeriods(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const items = await operationAssignmentService.listAssignmentPeriods(
      companyId,
      String(req.params.operationId),
    );
    res.status(200).json({ data: items.map(toOperationEmployeeAssignmentListItem) });
  },

  async cancelAssignment(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const assignment = await operationAssignmentService.cancelAssignment(
      companyId,
      String(req.params.operationId),
      String(req.params.assignmentId),
      req.auth?.userId ?? null,
    );
    res.status(200).json({ data: assignment });
  },

  async endAssignment(req: Request, res: Response) {
    const companyId = requireRequestCompanyId(req);
    const assignment = await operationAssignmentService.endAssignment(
      companyId,
      String(req.params.operationId),
      String(req.params.assignmentId),
      req.body.effectiveDate,
      req.auth?.userId ?? null,
    );
    res.status(200).json({ data: assignment });
  },
};
