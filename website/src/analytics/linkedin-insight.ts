import { readCookieConsent } from "./cookie-consent";
import {
  LINKEDIN_DEMO_REQUEST_CONVERSION_ID,
  LINKEDIN_INSIGHT_PARTNER_ID,
  LINKEDIN_INSIGHT_SCRIPT_SRC,
  LINKEDIN_PAID_DEMO_REQUEST_CONVERSION_ID,
} from "./linkedin-insight-ids";

const SCRIPT_SELECTOR = 'script[data-dop-linkedin-insight="1"]';

export function hasMarketingMeasurementConsent(): boolean {
  return readCookieConsent() === "accepted";
}

function bootstrapLintrkStub(): void {
  if (typeof window.lintrk === "function") {
    return;
  }
  const queue: Array<[string, Record<string, unknown>]> = [];
  window.lintrk = function lintrk(action: string, payload: Record<string, unknown>) {
    queue.push([action, payload]);
  };
  (window.lintrk as { q?: typeof queue }).q = queue;
}

function registerPartnerId(): void {
  const ids = (window._linkedin_data_partner_ids = window._linkedin_data_partner_ids ?? []);
  if (!ids.includes(LINKEDIN_INSIGHT_PARTNER_ID)) {
    ids.push(LINKEDIN_INSIGHT_PARTNER_ID);
  }
}

/** Carga insight.min.js solo si hay consentimiento de marketing aceptado. Idempotente. */
export function loadLinkedInInsightTag(): void {
  if (!hasMarketingMeasurementConsent()) {
    return;
  }
  registerPartnerId();
  bootstrapLintrkStub();
  if (document.querySelector(SCRIPT_SELECTOR)) {
    return;
  }
  const script = document.createElement("script");
  script.type = "text/javascript";
  script.async = true;
  script.dataset.dopLinkedinInsight = "1";
  script.src = LINKEDIN_INSIGHT_SCRIPT_SRC;
  const firstScript = document.getElementsByTagName("script")[0];
  if (firstScript?.parentNode) {
    firstScript.parentNode.insertBefore(script, firstScript);
    return;
  }
  (document.head ?? document.documentElement).appendChild(script);
}

export function removeLinkedInInsightTag(): void {
  document.querySelectorAll(SCRIPT_SELECTOR).forEach((node) => {
    node.remove();
  });
  delete window.lintrk;
  delete window._linkedin_data_partner_ids;
}

/** Registra una conversión por cuenta para la demo, con consentimiento y lintrk disponible. */
export function trackLinkedInDemoRequestConversion(): void {
  if (!hasMarketingMeasurementConsent() || typeof window.lintrk !== "function") {
    return;
  }
  window.lintrk("track", { conversion_id: LINKEDIN_DEMO_REQUEST_CONVERSION_ID });
  window.lintrk("track", { conversion_id: LINKEDIN_PAID_DEMO_REQUEST_CONVERSION_ID });
}

export function resetLinkedInInsightForTests(): void {
  removeLinkedInInsightTag();
}
