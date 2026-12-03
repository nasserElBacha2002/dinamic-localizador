/// <reference types="vite/client" />

/** Origen público de la app. El apex de marketing no publica /registro. */
export const OPERATIONS_APP_PUBLIC_ORIGIN = "https://app.dinamicoperations.com";

function stripTrailingSlash(value: string): string {
  return value.replace(/\/$/, "");
}

function readProcessEnvAppUrl(): string {
  const proc = (globalThis as { process?: { env?: { VITE_OPERATIONS_APP_URL?: string } } }).process;
  const value = proc?.env?.VITE_OPERATIONS_APP_URL?.trim();
  return value ? stripTrailingSlash(value) : "";
}

/**
 * URL base configurada de la app (sin barra final).
 * Vacío si no hay VITE_OPERATIONS_APP_URL: el login sigue relativo; el registro no.
 * El prerender corre en Node, donde Vite no reemplaza import.meta.env: también lee process.env.
 */
export function getOperationsAppUrl(): string {
  const fromEnv = import.meta.env?.VITE_OPERATIONS_APP_URL?.trim();
  if (fromEnv) {
    return stripTrailingSlash(fromEnv);
  }
  const fromTest = (globalThis as { __VITE_OPERATIONS_APP_URL__?: string }).__VITE_OPERATIONS_APP_URL__;
  if (fromTest?.trim()) {
    return stripTrailingSlash(fromTest.trim());
  }
  return readProcessEnvAppUrl();
}

/** Enlace a login: relativo `/login` en mismo dominio; absoluto solo si VITE_OPERATIONS_APP_URL está definida (dev). */
export function getOperationsLoginUrl(): string {
  const base = getOperationsAppUrl();
  if (!base) {
    return "/login";
  }
  return `${base}/login`;
}

/** Origen de /registro. Sin base configurada usa la app pública: el apex responde 404. */
function registrationOrigin(): string {
  return getOperationsAppUrl() || OPERATIONS_APP_PUBLIC_ORIGIN;
}

export function buildOperationsRegistrationUrl(query?: {
  planId?: string;
  tierId?: string;
  priceId?: string;
}): string {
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
  return `${registrationOrigin()}${suffix}`;
}

export function buildOperationsTrialRegistrationUrl(): string {
  return `${registrationOrigin()}/registro/prueba-gratis`;
}
