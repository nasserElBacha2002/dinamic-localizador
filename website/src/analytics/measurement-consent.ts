import { deleteMeasurementCookies } from "./cookie-consent";
import type { CookieConsentChoice } from "./cookie-consent-key";
import { CONSENT_DENIED, CONSENT_GRANTED } from "./gtag-consent-state";

export function applyMeasurementChoice(choice: CookieConsentChoice): void {
  const state = choice === "accepted" ? CONSENT_GRANTED : CONSENT_DENIED;
  window.gtag?.("consent", "update", { ...state });
  if (choice === "rejected") {
    deleteMeasurementCookies();
  }
}
