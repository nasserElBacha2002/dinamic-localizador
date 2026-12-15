import type { NextFunction, Request, Response } from "express";
import { isCommercialOperationalWriteExemptRequest } from "./commercial-operational-write-guard-allowlist";
import { commercialOperationalAccessService } from "../services/billing/commercial-operational-access.service";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Blocks operational mutations for trial-expired read-only and financial payment suspension.
 * GET/HEAD remain allowed (historical queries, exports, reports).
 */
export const commercialOperationalWriteGuard = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const companyId = req.companyId;
  if (!companyId) {
    next();
    return;
  }

  try {
    if (isCommercialOperationalWriteExemptRequest(req)) {
      next();
      return;
    }
    await commercialOperationalAccessService.assertCanMutateOperationalSurface(companyId);
    next();
  } catch (error) {
    next(error);
  }
};