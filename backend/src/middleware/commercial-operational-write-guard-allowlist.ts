import type { Request } from "express";

const manualAttendanceKind = (req: Request): string | null => {
  const body = req.body as { kind?: unknown } | undefined;
  return typeof body?.kind === "string" ? body.kind.toUpperCase() : null;
};

/**
 * POST/PATCH routes that only read or complete in-flight operational work (not new capacity).
 * Paths match mounted routers (e.g. `/attendance`, not `/attendances`).
 * Service-layer checks remain authoritative for attendance closure rules.
 */
export const isCommercialOperationalWriteExemptRequest = (req: Request): boolean => {
  const method = req.method.toUpperCase();
  const path = req.path.replace(/\/+$/, "") || "/";

  if (method === "POST" && /\/imports\/[^/]+\/preview$/i.test(path)) {
    return true;
  }

  if (method === "POST" && path.endsWith("/absence-requests/calculate")) {
    return true;
  }

  if (method === "POST" && path.endsWith("/attendance/manual/preview")) {
    return true;
  }

  if (method === "POST" && path.endsWith("/attendance/manual")) {
    return manualAttendanceKind(req) === "CHECK_OUT";
  }

  if (method === "PATCH" && /\/attendance\/[^/]+\/manual$/i.test(path)) {
    return manualAttendanceKind(req) === "CHECK_OUT";
  }

  return false;
};