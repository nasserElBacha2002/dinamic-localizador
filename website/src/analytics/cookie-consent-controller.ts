import { captureInitialCampaign, replayCampaignPageView } from "./campaign-attribution";
import { hideCookieBanner, initCookieBanner, showCookieBanner } from "./cookie-consent-banner";
import { readCookieConsent, writeCookieConsent } from "./cookie-consent";
import { trackWhatsAppContactClick } from "./marketing-events";
import { applyMeasurementChoice } from "./measurement-consent";
import { registerPromotionLinkAttribution } from "./promotion-link-attribution";

export function startCookieConsent(): void {
  registerPromotionLinkAttribution();
  document.addEventListener("click", trackWhatsAppContactClick);
  const initialCampaign = captureInitialCampaign();
  let choice = readCookieConsent();
  initCookieBanner((nextChoice) => {
    const shouldReplay = nextChoice === "accepted" && choice !== "accepted";
    choice = nextChoice;
    writeCookieConsent(choice);
    hideCookieBanner();
    applyMeasurementChoice(choice);
    if (shouldReplay) replayCampaignPageView(initialCampaign);
  });
  if (choice) {
    applyMeasurementChoice(choice);
    hideCookieBanner();
    return;
  }
  showCookieBanner({ focus: false });
}
