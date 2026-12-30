const CTA_ORIGINS = new Set([
  "commercial_plan",
  "cleaning_hero",
  "launch_campaign",
  "security_hero",
  "facility_hero",
]);

const FIELD_ALIASES = new Map<string, keyof NormalizedPromotionAttribution>([
  ["utm_source", "signup_source"],
  ["utm_medium", "signup_medium"],
  ["utm_campaign", "signup_campaign"],
  ["utm_content", "signup_content"],
  ["utm_term", "signup_term"],
  ["signup_source", "signup_source"],
  ["signup_medium", "signup_medium"],
  ["signup_campaign", "signup_campaign"],
  ["signup_content", "signup_content"],
  ["signup_term", "signup_term"],
  ["cta_origin", "cta_origin"],
  ["signup_landing_path", "signup_landing_path"],
  ["signup_referrer_domain", "signup_referrer_domain"],
]);

const JWT_SEGMENT = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;
const JWT_LIKE = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID_LIKE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_HEX_TOKEN = /^[0-9a-f]{32,}$/i;
const EMAIL_LIKE = /@[A-Za-z0-9.-]*\.[A-Za-z]{2,}/i;
const EMAIL_ENCODED = /%40/i;
const URL_SCHEME = /https?:\/\//i;
const URL_WWW = /\bwww\./i;

/** Páginas sueltas publicadas (sin barra final salvo `/`). */
const PUBLIC_WEBSITE_EXACT_PATHS = new Set([
  "/",
  "/software-empresas-limpieza",
  "/privacidad",
  "/preguntas-frecuentes",
]);

const LENGTH_BY_FIELD: Record<keyof NormalizedPromotionAttribution, number> = {
  signup_source: 128,
  signup_medium: 128,
  signup_campaign: 128,
  signup_content: 128,
  signup_term: 128,
  cta_origin: 128,
  signup_landing_path: 180,
  signup_referrer_domain: 128,
};

const MAX_JSON_LENGTH = 2000;

export type NormalizedPromotionAttribution = {
  signup_source?: string;
  signup_medium?: string;
  signup_campaign?: string;
  signup_content?: string;
  signup_term?: string;
  cta_origin?: string;
  signup_landing_path?: string;
  signup_referrer_domain?: string;
};

const hasControlChar = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
};

const looksLikePhone = (value: string): boolean => {
  if (/^\+\d/.test(value)) {
    return true;
  }
  if (/\(\d{2,5}\)/.test(value) && /[\d\s().+-]/.test(value)) {
    return true;
  }
  if (/\d{2,4}[\s.-]+\d{3,4}[\s.-]+\d{3,4}/.test(value)) {
    return true;
  }
  return false;
};

const containsEmailLikeMarker = (value: string): boolean =>
  value.includes("@") || EMAIL_ENCODED.test(value) || EMAIL_LIKE.test(value);

const rejectSensitiveScalar = (value: string): boolean =>
  hasControlChar(value) ||
  containsEmailLikeMarker(value) ||
  looksLikePhone(value) ||
  URL_SCHEME.test(value) ||
  URL_WWW.test(value) ||
  JWT_LIKE.test(value) ||
  JWT_SEGMENT.test(value) ||
  UUID_LIKE.test(value) ||
  LONG_HEX_TOKEN.test(value) ||
  value.includes("?") ||
  value.includes("#");

const normalizeMarketingPath = (pathOnly: string): string => {
  if (pathOnly.length > 1 && pathOnly.endsWith("/")) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly;
};

const PUBLIC_MARKETING_SECTIONS = ["blog", "recursos", "soluciones", "casos-de-uso"] as const;
const PATH_SEGMENT = /^[\w.%\-áéíóúñü]+$/iu;

const matchesMarketingSectionPath = (path: string): boolean => {
  for (const section of PUBLIC_MARKETING_SECTIONS) {
    const root = `/${section}`;
    if (path === root) {
      return true;
    }
    const prefix = `${root}/`;
    if (!path.startsWith(prefix)) {
      continue;
    }
    const remainder = path.slice(prefix.length);
    if (!remainder) {
      continue;
    }
    if (section === "casos-de-uso") {
      if (/^[\w./%\-áéíóúñü]+$/iu.test(remainder)) {
        return true;
      }
      continue;
    }
    if (remainder.includes("/")) {
      continue;
    }
    if (PATH_SEGMENT.test(remainder)) {
      return true;
    }
  }
  return false;
};

const isPublicWebsitePath = (pathOnly: string): boolean => {
  const path = normalizeMarketingPath(pathOnly);
  if (!path.startsWith("/") || path.startsWith("//")) {
    return false;
  }
  if (path.includes("..") || path.includes("@") || path.includes("%40")) {
    return false;
  }
  if (PUBLIC_WEBSITE_EXACT_PATHS.has(path)) {
    return true;
  }
  return matchesMarketingSectionPath(path);
};

const sanitizePath = (value: string): string | undefined => {
  const trimmed = value.trim();
  const pathOnly = trimmed.split("?")[0]?.split("#")[0] ?? "";
  const normalized = normalizeMarketingPath(pathOnly);
  if (
    !isPublicWebsitePath(normalized) ||
    normalized.length > LENGTH_BY_FIELD.signup_landing_path
  ) {
    return undefined;
  }
  return normalized;
};

const sanitizeDomain = (value: string): string | undefined => {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.includes("/") || trimmed.includes("@")) {
    return undefined;
  }
  if (URL_SCHEME.test(trimmed) || URL_WWW.test(trimmed)) {
    return undefined;
  }
  const host = trimmed.replace(/^\.+/, "");
  if (!/^[a-z0-9.-]+$/.test(host) || host.length > LENGTH_BY_FIELD.signup_referrer_domain) {
    return undefined;
  }
  return host;
};

const sanitizeScalar = (
  field: keyof NormalizedPromotionAttribution,
  raw: unknown,
): string | undefined => {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!trimmed || rejectSensitiveScalar(trimmed)) {
    return undefined;
  }
  const max = LENGTH_BY_FIELD[field];
  const clipped = trimmed.length > max ? trimmed.slice(0, max) : trimmed;

  if (field === "signup_landing_path") {
    return sanitizePath(clipped);
  }
  if (field === "signup_referrer_domain") {
    return sanitizeDomain(clipped);
  }
  if (field === "cta_origin") {
    return CTA_ORIGINS.has(clipped) ? clipped : undefined;
  }
  return clipped;
};

export function sanitizePublicPromotionRegistrationAttribution(
  input: unknown,
): NormalizedPromotionAttribution | undefined {
  if (input === null || input === undefined) {
    return undefined;
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    return undefined;
  }

  const source = input as Record<string, unknown>;
  const normalized: NormalizedPromotionAttribution = {};
  for (const rawKey of Object.keys(source)) {
    if (!Object.hasOwn(source, rawKey)) {
      continue;
    }
    const target = FIELD_ALIASES.get(rawKey);
    if (!target || normalized[target] !== undefined) {
      continue;
    }
    const value = sanitizeScalar(target, source[rawKey]);
    if (value) {
      normalized[target] = value;
    }
  }

  if (Object.keys(normalized).length === 0) {
    return undefined;
  }

  const json = JSON.stringify(normalized);
  if (json.length > MAX_JSON_LENGTH) {
    return undefined;
  }

  return normalized;
}

export function serializePromotionAttribution(
  attribution: NormalizedPromotionAttribution,
): string {
  return JSON.stringify(attribution);
}