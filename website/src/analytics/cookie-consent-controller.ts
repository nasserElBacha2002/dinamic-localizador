import { captureInitialCampaign, replayCampaignPageView } from "./campaign-attribution";
import { hideCookieBanner, initCookieBanner, showCookieBanner } from "./cookie-consent-banner";
import { readCookieConsent, writeCookieConsent } from "./cookie-consent";
import { applyMeasurementChoice } from "./measurement-consent";

export function startCookieConsent(): void {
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
