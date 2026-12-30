import { deleteMeasurementCookies, rememberCookieConsentChoice } from "./cookie-consent";
import type { CookieConsentChoice } from "./cookie-consent-key";
import { CONSENT_DENIED, CONSENT_GRANTED } from "./gtag-consent-state";
import { loadLinkedInInsightTag, removeLinkedInInsightTag } from "./linkedin-insight";
import {
  clearPromotionEntrySession,
  redrawPromotionRegistrationLinks,
} from "./promotion-link-attribution";

export function applyMeasurementChoice(choice: CookieConsentChoice): void {
  rememberCookieConsentChoice(choice);
  const state = choice === "accepted" ? CONSENT_GRANTED : CONSENT_DENIED;
  window.gtag?.("consent", "update", { ...state });
  if (choice === "accepted") {
    loadLinkedInInsightTag();
  } else {
    removeLinkedInInsightTag();
    deleteMeasurementCookies();
    clearPromotionEntrySession();
  }
  redrawPromotionRegistrationLinks();
}
