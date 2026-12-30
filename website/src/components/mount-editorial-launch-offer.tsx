import { createRoot } from "react-dom/client";
import { FACILITY_EDITORIAL_PATH, SECURITY_EDITORIAL_PATH } from "../content/editorial-launch-offer";
import { PublicLaunchOfferSlot } from "../sections/PublicLaunchOfferSlot";
import "./mount-editorial-launch-offer.css";

function ctaLocationForPath(pathname: string): "security_hero" | "facility_hero" | null {
  if (pathname === SECURITY_EDITORIAL_PATH) {
    return "security_hero";
  }
  if (pathname === FACILITY_EDITORIAL_PATH) {
    return "facility_hero";
  }
  return null;
}

export function mountEditorialLaunchOffer(container: HTMLElement): void {
  const ctaLocation = ctaLocationForPath(window.location.pathname);
  if (!ctaLocation) {
    return;
  }
  createRoot(container).render(<PublicLaunchOfferSlot ctaLocation={ctaLocation} />);
}