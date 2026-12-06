import { COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent-key";
import { CONSENT_DENIED, CONSENT_GRANTED } from "./gtag-consent-state";

/** GA4 de Dinamic Operations. La app no configura la etiqueta de Google Ads. */
export const GA4_MEASUREMENT_ID = "G-1H3KHWMSHE";

export const GTAG_SCRIPT_SRC = `https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`;

/**
 * Snippet bloqueante. Corre antes de gtag.js: consentimiento denegado por defecto,
 * redacción de datos de ads y, si ya se aceptó, update a granted antes del config.
 * page_location no incluye query, hash ni segmentos que son ids.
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
var dopPath = '/';
var dopLocation = '';
var dopReferrer = '';
try {
  var dopSafePath = function (value) {
    if (typeof value !== 'string' || value.charAt(0) !== '/' || value.indexOf('@') !== -1 || value.indexOf('?') !== -1 || value.indexOf('#') !== -1 || value.indexOf('=') !== -1 || value.indexOf('&') !== -1 || value.length > 180) {
      return '/';
    }
    var parts = value.split('/');
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part) || /^[0-9]{2,}$/.test(part)) continue;
      kept.push(part);
    }
    var next = '/' + kept.join('/');
    return next.length > 180 ? '/' : next;
  };
  dopPath = dopSafePath(window.location && window.location.pathname);
  var dopOrigin = window.location && window.location.origin;
  if (typeof dopOrigin === 'string' && dopOrigin.length > 0 && dopOrigin.indexOf('@') === -1) {
    dopLocation = dopOrigin + dopPath;
  }
  var dopRawRef = window.document && window.document.referrer;
  if (dopRawRef) {
    var dopRef = new URL(dopRawRef);
    if (dopRef.origin.indexOf('@') === -1) {
      dopReferrer = dopRef.origin + dopSafePath(dopRef.pathname);
    }
  }
} catch (e) {}
window.gtag('js', new Date());
window.gtag('config',${JSON.stringify(GA4_MEASUREMENT_ID)},{
  page_path: dopPath,
  page_location: dopLocation,
  page_referrer: dopReferrer
});
`.trim();

export function buildGtagHeadSnippet(): string {
  return `<script data-dop-gtag-loader>
${GTAG_BOOT_SOURCE}
</script>
<script async data-dop-gtag="1" src="${GTAG_SCRIPT_SRC}"></script>`;
}
