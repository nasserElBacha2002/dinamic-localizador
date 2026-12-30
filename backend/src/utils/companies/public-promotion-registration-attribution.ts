const CTA_ORIGINS = new Set([
  "commercial_plan",
  "cleaning_hero",
  "launch_campaign",
  "security_hero",
  "facility_hero",
]);

const FIELD_ALIASES: Record<string, keyof NormalizedPromotionAttribution> = {
  utm_source: "signup_source",
  utm_medium: "signup_medium",
  utm_campaign: "signup_campaign",
  utm_content: "signup_content",
  utm_term: "signup_term",
  signup_source: "signup_source",
  signup_medium: "signup_medium",
  signup_campaign: "signup_campaign",
  signup_content: "signup_content",
  signup_term: "signup_term",
  cta_origin: "cta_origin",
  signup_landing_path: "signup_landing_path",
  signup_referrer_domain: "signup_referrer_domain",
};

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const EMAIL_LIKE = /@[\w.-]+\.\w{2,}/i;
const PHONE_LIKE = /(?:\+?\d[\d\s().-]{7,}\d)/;
const URL_LIKE = /https?:\/\/|\/\/[\w.-]+\//i;
const UUID_LIKE =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i;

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

const rejectSensitiveValue = (value: string): boolean =>
  CONTROL_CHARS.test(value) ||
  EMAIL_LIKE.test(value) ||
  PHONE_LIKE.test(value) ||
  URL_LIKE.test(value) ||
  UUID_LIKE.test(value) ||
  value.includes("?") ||
  value.includes("#");

const sanitizePath = (value: string): string | undefined => {
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.includes("@")) {
    return undefined;
  }
  const pathOnly = trimmed.split("?")[0]?.split("#")[0] ?? "";
  if (!pathOnly.startsWith("/") || pathOnly.length > LENGTH_BY_FIELD.signup_landing_path) {
    return undefined;
  }
  return pathOnly;
};

const sanitizeDomain = (value: string): string | undefined => {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.includes("/") || trimmed.includes("@")) {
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
  if (!trimmed || rejectSensitiveValue(trimmed)) {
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
  if (clipped.length > max) {
    return undefined;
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

  const normalized: NormalizedPromotionAttribution = {};
  for (const [rawKey, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const target = FIELD_ALIASES[rawKey];
    if (!target || normalized[target] !== undefined) {
      continue;
    }
    const value = sanitizeScalar(target, rawValue);
    if (value) {
      normalized[target] = value;
    }
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

export function serializePromotionAttribution(
  attribution: NormalizedPromotionAttribution,
): string {
  return JSON.stringify(attribution);
}