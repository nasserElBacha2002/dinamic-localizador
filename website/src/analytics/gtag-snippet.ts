import { COOKIE_CONSENT_STORAGE_KEY, LEGACY_COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent-key";
import { CONSENT_DEFAULT, CONSENT_DENIED, CONSENT_GRANTED } from "./gtag-consent-state";

/** Únicos IDs de medición de Dinamic Operations. No agregar IDs de otros productos. */
export const GA4_MEASUREMENT_ID = "G-1H3KHWMSHE";
export const GOOGLE_ADS_ID = "AW-18609278201";

export const GTAG_SCRIPT_SRC = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;

/**
 * Snippet bloqueante. Corre antes de gtag.js: aplica el default y la elección guardada
 * antes de configurar las etiquetas.
 */
export const GTAG_BOOT_SOURCE = `
window.dataLayer = window.dataLayer || [];
window.gtag = window.gtag || function gtag(){window.dataLayer.push(arguments);};
window.gtag('consent','default',${JSON.stringify(CONSENT_DEFAULT)});
window.gtag('set','ads_data_redaction',true);
window.gtag('set','url_passthrough',true);
{
  let choice = null;
  try {
    const storage = localStorage;
    const canonicalKey = ${JSON.stringify(COOKIE_CONSENT_STORAGE_KEY)};
    const legacyKey = ${JSON.stringify(LEGACY_COOKIE_CONSENT_STORAGE_KEY)};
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
window.gtag('config',${JSON.stringify(GA4_MEASUREMENT_ID)});
window.gtag('config',${JSON.stringify(GOOGLE_ADS_ID)});
`.trim();

export function buildGtagHeadSnippet(): string {
  return `<script data-dop-gtag-loader>
${GTAG_BOOT_SOURCE}
</script>
<script async data-dop-gtag="1" src="${GTAG_SCRIPT_SRC}"></script>`;
}
