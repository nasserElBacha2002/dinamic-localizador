/// <reference types="vite/client" />

/** URL base de la app operativa (sin barra final). Vacío = mismo origen (producción unificada). */
export function getOperationsAppUrl(): string {
  const fromEnv = import.meta.env?.VITE_OPERATIONS_APP_URL?.trim();
  if (fromEnv) {
    return fromEnv.replace(/\/$/, "");
  }
  const fromTest = (globalThis as { __VITE_OPERATIONS_APP_URL__?: string }).__VITE_OPERATIONS_APP_URL__;
  if (fromTest?.trim()) {
    return fromTest.trim().replace(/\/$/, "");
  }
  return "";
}

/** Enlace a login: relativo `/login` en mismo dominio; absoluto solo si VITE_OPERATIONS_APP_URL está definida (dev). */
export function getOperationsLoginUrl(): string {
  const base = getOperationsAppUrl();
  if (!base) {
    return "/login";
  }
  return `${base}/login`;
}

export function buildOperationsRegistrationUrl(query?: {
  planId?: string;
  tierId?: string;
  priceId?: string;
}): string {
  const base = getOperationsAppUrl();
  const path = "/registro";
  const params = new URLSearchParams();
  if (query?.planId) {
    params.set("planId", query.planId);
  }
  if (query?.tierId) {
    params.set("tierId", query.tierId);
  }
  if (query?.priceId) {
    params.set("priceId", query.priceId);
  }
  const suffix = params.toString() ? `${path}?${params.toString()}` : path;
  if (!base) {
    return suffix;
  }
  return `${base}${suffix}`;
}

export function buildOperationsTrialRegistrationUrl(): string {
  const base = getOperationsAppUrl();
  const path = "/registro/prueba-gratis";
  if (!base) {
    return path;
  }
  return `${base}${path}`;
}
