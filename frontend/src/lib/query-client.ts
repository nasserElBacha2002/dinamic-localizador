import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import {
  ACTIVE_COMPANY_REQUIRED,
  ActiveCompanyRequiredError,
  notifyCompanySelectionRequired,
} from "../api/company-path";
import { ApiError } from "../utils/errors";

const isDeterministicClientError = (error: unknown): boolean => {
  if (!(error instanceof ApiError) || error.status === undefined) {
    return false;
  }

  // 408 (timeout) y 429 (rate limit) pueden resolverse solos: se mantienen los reintentos.
  return error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
};

const shouldNotRetry = (error: unknown): boolean => {
  if (error instanceof ActiveCompanyRequiredError) {
    return true;
  }

  if (
    error instanceof ApiError &&
    (error.code === "COMPANY_SELECTION_REQUIRED" || error.code === ACTIVE_COMPANY_REQUIRED)
  ) {
    return true;
  }

  return isDeterministicClientError(error);
};

/**
 * Política global de reintentos (queries y mutations): un solo reintento para 5xx y errores de red,
 * ninguno para 4xx salvo 408 y 429. Un 401 no se reintenta: el interceptor de `apiClient` ya
 * resuelve la sesión (cierra la sesión si el token no sirve) antes de que el error llegue acá.
 */
export const shouldRetryRequest = (failureCount: number, error: unknown): boolean => {
  if (shouldNotRetry(error)) {
    return false;
  }

  return failureCount < 1;
};

const handleQueryError = (error: unknown): void => {
  if (error instanceof ActiveCompanyRequiredError) {
    notifyCompanySelectionRequired();
  }
};

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: handleQueryError,
  }),
  mutationCache: new MutationCache({
    onError: handleQueryError,
  }),
  defaultOptions: {
    queries: {
      retry: shouldRetryRequest,
    },
    mutations: {
      retry: shouldRetryRequest,
    },
  },
});
