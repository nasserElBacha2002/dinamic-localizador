import { env } from "../../config/env";
import {
  MARKETING_COOKIE_CONSENT_STORAGE_KEY,
  MARKETING_LEGACY_COOKIE_CONSENT_STORAGE_KEY,
  MARKETING_GOOGLE_ADS_ID,
} from "./marketing-public-measurement-ids";

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const CONSENT_DENIED = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
} as const;

const CONSENT_DEFAULT = {
  ...CONSENT_DENIED,
  analytics_storage: "granted",
  wait_for_update: 500,
} as const;

const CONSENT_GRANTED = {
  ad_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
  analytics_storage: "granted",
} as const;

export const MARKETING_BLOG_COOKIE_CONSENT_SCRIPT_PATH = "/marketing/cookie-consent.js";

export const buildMarketingBlogCookieConsentScriptTag = (): string =>
  `<script type="module" src="${MARKETING_BLOG_COOKIE_CONSENT_SCRIPT_PATH}"></script>`;

const buildGtagSnippet = (measurementId: string, cspNonce?: string | null): string => {
  const nonceAttr = cspNonce?.trim() ? ` nonce="${escapeHtml(cspNonce.trim())}"` : "";
  const scriptSrc = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  const boot = `
window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function gtag(){window.dataLayer.push(arguments);};
window.gtag('consent','default',${JSON.stringify(CONSENT_DEFAULT)});
window.gtag('set','ads_data_redaction',true);
window.gtag('set','url_passthrough',true);
{
  let choice = null;
  try {
    const storage = localStorage;
    const canonicalKey = ${JSON.stringify(MARKETING_COOKIE_CONSENT_STORAGE_KEY)};
    const legacyKey = ${JSON.stringify(MARKETING_LEGACY_COOKIE_CONSENT_STORAGE_KEY)};
    const canonical = storage.getItem(canonicalKey);
    if (canonical === 'accepted' || canonical === 'rejected') {
      choice = canonical;
      storage.removeItem(legacyKey);
    } else {
      const legacy = storage.getItem(legacyKey);
      if (legacy === 'accepted' || legacy === 'rejected') {
        choice = legacy;
        storage.setItem(canonicalKey, legacy);
        storage.removeItem(legacyKey);
      }
    }
  } catch {
    // Storage can be blocked or read-only.
  }
  if (choice === 'accepted') {
    window.gtag('consent','update',${JSON.stringify(CONSENT_GRANTED)});
  } else if (choice === 'rejected') {
    window.gtag('consent','update',${JSON.stringify(CONSENT_DENIED)});
  }
}
window.gtag('js', new Date());
window.gtag('config',${JSON.stringify(measurementId)});
window.gtag('config',${JSON.stringify(MARKETING_GOOGLE_ADS_ID)});
`.trim();

  return `<script data-dop-gtag-loader${nonceAttr}>
${boot}
</script>
<script async data-dop-gtag="1" src="${escapeHtml(scriptSrc)}"></script>`;
};

export const buildMarketingBlogPublicHeadExtras = (options?: {
  ga4MeasurementId?: string | null;
  googleSiteVerification?: string | null;
  cspNonce?: string | null;
}): string => {
  const parts: string[] = [];
  const verification = (
    options?.googleSiteVerification ?? env.MARKETING_GOOGLE_SITE_VERIFICATION
  )?.trim();
  if (verification) {
    parts.push(
      `<meta name="google-site-verification" content="${escapeHtml(verification)}" />`,
    );
  }
  const ga4 = (options?.ga4MeasurementId ?? env.MARKETING_GA4_MEASUREMENT_ID)?.trim();
  if (ga4) {
    parts.push(buildGtagSnippet(ga4, options?.cspNonce));
  }
  return parts.join("\n  ");
};