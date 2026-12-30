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

const JWT_LIKE = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const EMAIL_LIKE = /@[A-Za-z0-9.-]*\.[A-Za-z]{2,}/i;
const EMAIL_ENCODED = /%40/i;
const URL_SCHEME = /https?:\/\//i;
const URL_WWW = /\bwww\./i;
const PRIVATE_PATH_PREFIXES = [
  "/api/",
  "/companies/",
  "/employees/",
  "/login",
  "/registro/",
  "/admin",
  "/platform/",
] as const;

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

const rejectSensitiveScalar = (value: string): boolean =>
  hasControlChar(value) ||
  EMAIL_LIKE.test(value) ||
  EMAIL_ENCODED.test(value) ||
  looksLikePhone(value) ||
  URL_SCHEME.test(value) ||
  URL_WWW.test(value) ||
  JWT_LIKE.test(value) ||
  value.includes("?") ||
  value.includes("#");

const isPublicWebsitePath = (pathOnly: string): boolean => {
  if (!pathOnly.startsWith("/") || pathOnly.startsWith("//")) {
    return false;
  }
  if (pathOnly.includes("..") || pathOnly.includes("@")) {
    return false;
  }
  const lower = pathOnly.toLowerCase();
  for (const prefix of PRIVATE_PATH_PREFIXES) {
    if (lower === prefix.slice(0, -1) || lower.startsWith(prefix)) {
      return false;
    }
  }
  return /^\/[\w./%\-áéíóúñü]*$/iu.test(pathOnly);
};

const sanitizePath = (value: string): string | undefined => {
  const trimmed = value.trim();
  const pathOnly = trimmed.split("?")[0]?.split("#")[0] ?? "";
  if (!isPublicWebsitePath(pathOnly) || pathOnly.length > LENGTH_BY_FIELD.signup_landing_path) {
    return undefined;
  }
  return pathOnly;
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