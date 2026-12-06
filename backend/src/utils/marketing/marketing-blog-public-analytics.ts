import { env } from "../../config/env";

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const COOKIE_CONSENT_STORAGE_KEY = "dop-cookie-consent";

const buildGtagSnippet = (measurementId: string, cspNonce?: string | null): string => {
  const nonceAttr = cspNonce?.trim() ? ` nonce="${escapeHtml(cspNonce.trim())}"` : "";
  const scriptSrc = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  const boot = `
window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function gtag(){window.dataLayer.push(arguments);};
window.gtag('consent','default',${JSON.stringify({
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
  })});
window.gtag('set','ads_data_redaction',true);
try {
  if (localStorage.getItem(${JSON.stringify(COOKIE_CONSENT_STORAGE_KEY)}) === 'accepted') {
    window.gtag('consent','update',${JSON.stringify({
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "granted",
      analytics_storage: "granted",
    })});
  }
} catch (e) {}
window.gtag('js', new Date());
window.gtag('config',${JSON.stringify(measurementId)});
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