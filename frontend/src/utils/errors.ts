import axios from "axios";
import type { ApiErrorBody } from "../types/api";

export class ApiError extends Error {
  readonly code: string;
  readonly status?: number;
  /** `error.details` del body del backend, si vino (p. ej. eligibleCount en 409). */
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    status?: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isRecurringWorkdaySyncError(error: unknown): boolean {
  return parseApiError(error).code === "RECURRING_WORKDAY_SYNC_FAILED";
}

export function isAbsenceWorkdaySyncError(error: unknown): boolean {
  return parseApiError(error).code === "ABSENCE_WORKDAY_SYNC_FAILED";
}

export function getApiErrorMessage(error: unknown, fallback = "Ocurrió un error inesperado"): string {
  if (error instanceof ApiError) {
    return error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return fallback;
}

/** Network / gateway failures where the server outcome is unknown (safe to retry same adminRequestKey). */
export function isUncertainCatalogMutationError(error: unknown): boolean {
  const parsed = parseApiError(error);
  if (parsed.code === "NETWORK_ERROR") {
    return true;
  }
  return (
    parsed.status === 408 ||
    parsed.status === 500 ||
    parsed.status === 502 ||
    parsed.status === 503 ||
    parsed.status === 504
  );
}

/** Response indicates the server evaluated and rejected the mutation payload (outcome known). */
const NON_DEFINITIVE_CONFLICT_CODES = new Set(["BILLING_CATALOG_ADMIN_REQUEST_EXISTS"]);

export function isDefinitiveCatalogMutationError(error: unknown): boolean {
  const parsed = parseApiError(error);
  if (parsed.code === "VALIDATION_ERROR") {
    return true;
  }
  if (parsed.status === 409 && NON_DEFINITIVE_CONFLICT_CODES.has(parsed.code)) {
    return false;
  }
  if (parsed.status === 400 || parsed.status === 409 || parsed.status === 422) {
    return true;
  }
  return false;
}

export function shouldPreserveUncertainCatalogIntent(error: unknown, boundRetry: boolean): boolean {
  if (isUncertainCatalogMutationError(error)) {
    return true;
  }
  if (!boundRetry) {
    return false;
  }
  return !isDefinitiveCatalogMutationError(error);
}

export function getApiErrorCode(error: unknown): string | undefined {
  if (error instanceof ApiError) {
    return error.code;
  }

  return undefined;
}

export function parseApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (axios.isAxiosError<ApiErrorBody>(error)) {
    if (!error.response) {
      return new ApiError(
        "No se pudo conectar con el servidor. Confirmá que el API esté en marcha y que el origen (localhost vs 127.0.0.1) esté permitido.",
        "NETWORK_ERROR",
      );
    }
    const code = error.response.data?.error?.code ?? "UNKNOWN_ERROR";
    const message = error.response.data?.error?.message ?? error.message;
    const details = error.response.data?.error?.details;
    return new ApiError(
      message,
      code,
      error.response.status,
      details !== null && typeof details === "object" && !Array.isArray(details)
        ? details
        : undefined,
    );
  }

  if (error instanceof Error) {
    return new ApiError(error.message, "UNKNOWN_ERROR");
  }

  return new ApiError("Ocurrió un error inesperado", "UNKNOWN_ERROR");
}
