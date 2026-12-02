export type PublicTrialRegistrationStatus = {
  enabled: boolean;
  available: boolean;
};

function resolveApiBaseUrl(): string | null {
  const viteEnv = (import.meta as { env?: { VITE_API_URL?: string } }).env;
  const fromMeta = viteEnv?.VITE_API_URL?.trim();
  const fromGlobal = (globalThis as { __VITE_API_URL__?: string }).__VITE_API_URL__?.trim();
  return fromMeta || fromGlobal || null;
}

function joinApiUrl(path: string): string {
  const base = resolveApiBaseUrl();
  if (!base) {
    throw new Error("VITE_API_URL no está configurada");
  }
  const normalized = base.replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${normalized}${suffix}`;
}

export function isPublicTrialRegistrationEnabled(): boolean {
  return Boolean(resolveApiBaseUrl());
}

export async function fetchPublicTrialRegistrationStatus(
  signal?: AbortSignal,
): Promise<PublicTrialRegistrationStatus> {
  const response = await fetch(joinApiUrl("/public/commercial/trial-registration"), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  const payload = (await response.json().catch(() => null)) as
    | { data?: PublicTrialRegistrationStatus }
    | null;
  if (!response.ok) {
    throw new Error("No pudimos confirmar el registro de prueba.");
  }
  if (!payload?.data) {
    throw new Error("No pudimos confirmar el registro de prueba.");
  }
  return payload.data;
}