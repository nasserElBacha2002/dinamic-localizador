import { ATTRIBUTION_SUPPRESSED_PARAM } from "./promotion-registration-attribution.constants";

const ATTRIBUTION_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "cta_origin",
  "signup_landing_path",
  "signup_referrer_domain",
  "signup_source",
  "signup_medium",
  "signup_campaign",
  "signup_content",
  "signup_term",
] as const;

const PUBLIC_SITE_SUFFIXES = ["dinamicoperations.com"];

const CLICK_ID_KEYS = ["gclid", "gbraid", "wbraid"] as const;

function hostnameAllowedAsReferrer(hostname: string): string | undefined {
  const host = hostname.trim().toLowerCase().replace(/^www\./, "");
  if (!host || host === "localhost") {
    return undefined;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return undefined;
  }
  if (PUBLIC_SITE_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
    return undefined;
  }
  if (!/^[a-z0-9.-]+$/.test(host) || host.length > 128) {
    return undefined;
  }
  return host;
}

function hasUtm(params: URLSearchParams): boolean {
  return Boolean(
    params.get("utm_source") ||
      params.get("utm_medium") ||
      params.get("utm_campaign") ||
      params.get("utm_content") ||
      params.get("utm_term"),
  );
}

function hasClickId(params: URLSearchParams): boolean {
  return CLICK_ID_KEYS.some((key) => Boolean(params.get(key)));
}

function readDocumentReferrerDomain(): string | undefined {
  const ref = typeof document !== "undefined" ? document.referrer : "";
  if (!ref) {
    return undefined;
  }
  try {
    return hostnameAllowedAsReferrer(new URL(ref).hostname);
  } catch {
    return undefined;
  }
}

export function buildPromotionRegistrationAttribution(
  searchParams: URLSearchParams,
): Record<string, string> | undefined {
  try {
    if (searchParams.get(ATTRIBUTION_SUPPRESSED_PARAM) === "1") {
      return undefined;
    }

    const attribution: Record<string, string> = {};
    for (const key of ATTRIBUTION_KEYS) {
      const value = searchParams.get(key)?.trim();
      if (value) {
        attribution[key] = value;
      }
    }

    if (hasClickId(searchParams) && !hasUtm(new URLSearchParams(attribution))) {
      if (!attribution.utm_source) {
        attribution.utm_source = "google";
      }
      if (!attribution.utm_medium) {
        attribution.utm_medium = "cpc";
      }
    }

    const hasCampaign =
      hasUtm(new URLSearchParams(attribution)) ||
      Boolean(attribution.signup_source) ||
      Boolean(attribution.signup_referrer_domain);

    if (!hasCampaign) {
      const referrer = readDocumentReferrerDomain();
      if (referrer) {
        attribution.signup_referrer_domain = referrer;
      } else if (!attribution.signup_source) {
        attribution.signup_source = "direct";
      }
    }

    return Object.keys(attribution).length > 0 ? attribution : undefined;
  } catch {
    return undefined;
  }
}