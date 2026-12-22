export type PublicLaunchPromotionStage = {
  stageOrder: number;
  stageKind: string;
  periodCount: number;
  contractualCommitment: boolean;
  summary: string;
};

export type PublicLaunchPromotion = {
  promotionCode: string;
  displayName: string;
  description: string | null;
  referenceCurrency: string;
  referenceMonthlyAmount: string;
  settlementNote: string;
  stages: PublicLaunchPromotionStage[];
  billingPlanId: string;
  registrationEligible: boolean;
  registrationPath: string;
};

export type PublicLaunchPromotionResponse = {
  available: boolean;
  promotion: PublicLaunchPromotion | null;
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

export function isPublicLaunchPromotionEnabled(): boolean {
  return Boolean(resolveApiBaseUrl());
}

export async function fetchPublicLaunchPromotion(
  promotionCode?: string,
  signal?: AbortSignal,
): Promise<PublicLaunchPromotionResponse> {
  const query = promotionCode ? `?promotionCode=${encodeURIComponent(promotionCode)}` : "";
  const response = await fetch(joinApiUrl(`/public/commercial/launch-promotion${query}`), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  const payload = (await response.json().catch(() => null)) as
    | { data?: PublicLaunchPromotionResponse }
    | null;
  if (!response.ok || !payload?.data) {
    throw new Error("No pudimos cargar la promoción.");
  }
  return payload.data;
}