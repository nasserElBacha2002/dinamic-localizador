import { hideCookieBanner, initCookieBanner, showCookieBanner } from "./cookie-consent-banner";
import { readCookieConsent, writeCookieConsent } from "./cookie-consent";
import type { CookieConsentChoice } from "./cookie-consent-key";
import { applyMeasurementChoice } from "./measurement-consent";

function choose(choice: CookieConsentChoice): void {
  writeCookieConsent(choice);
  hideCookieBanner();
  applyMeasurementChoice(choice);
}

export function startCookieConsent(): void {
  initCookieBanner(choose);
  const choice = readCookieConsent();
  if (choice === "accepted" || choice === "rejected") {
    applyMeasurementChoice(choice);
    hideCookieBanner();
    return;
  }
  showCookieBanner({ focus: false });
}
