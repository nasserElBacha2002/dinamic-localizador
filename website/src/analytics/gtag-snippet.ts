import { COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent-key";
import { CONSENT_DENIED, CONSENT_GRANTED } from "./gtag-consent-state";

/** Únicos IDs de medición de Dinamic Operations. No agregar IDs de otros productos. */
export const GA4_MEASUREMENT_ID = "G-1H3KHWMSHE";
export const GOOGLE_ADS_ID = "AW-18609278201";

export const GTAG_SCRIPT_SRC = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;

/**
 * Snippet bloqueante. Corre antes de gtag.js: consentimiento denegado por defecto,
 * redacción de datos de ads y, si ya se aceptó, update a granted antes de los config.
 */
export const GTAG_BOOT_SOURCE = `
window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function gtag(){window.dataLayer.push(arguments);};
window.gtag('consent','default',${JSON.stringify(CONSENT_DENIED)});
window.gtag('set','ads_data_redaction',true);
try {
  if (localStorage.getItem(${JSON.stringify(COOKIE_CONSENT_STORAGE_KEY)}) === 'accepted') {
    window.gtag('consent','update',${JSON.stringify(CONSENT_GRANTED)});
  }
} catch (e) {}
window.gtag('js', new Date());
window.gtag('config',${JSON.stringify(GA4_MEASUREMENT_ID)});
window.gtag('config',${JSON.stringify(GOOGLE_ADS_ID)});
`.trim();

export function buildGtagHeadSnippet(): string {
  return `<script data-dop-gtag-loader>
${GTAG_BOOT_SOURCE}
</script>
<script async data-dop-gtag="1" src="${GTAG_SCRIPT_SRC}"></script>`;
}
