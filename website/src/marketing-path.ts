import { CLEANING_LANDING_SEO } from "./content/cleaning-landing-content";
import { LAUNCH_PROMOTION_LANDING_SEO } from "./content/launch-promotion-landing-content";
import { PRIVACY_POLICY_SEO } from "./content/privacy-policy-content";

import { LANDING_INTERNAL_LINKS } from "./content/landing-editorial";

export type MarketingRoute = "home" | "cleaning" | "privacy" | "faq" | "launchPromotion";

export function normalizeMarketingPathname(pathname: string): string {
  const raw = pathname.replace(/\/+$/, "") || "/";
  if (raw === "/software-empresas-limpieza") {
    return CLEANING_LANDING_SEO.pathname;
  }
  if (raw === "/privacidad") {
    return PRIVACY_POLICY_SEO.pathname;
  }
  if (raw === "/lanzamiento-argentina-2027") {
    return LAUNCH_PROMOTION_LANDING_SEO.pathname;
  }
  if (`${raw}/` === LANDING_INTERNAL_LINKS.faq) {
    return LANDING_INTERNAL_LINKS.faq;
  }
  if (raw === "/") {
    return "/";
  }
  return raw;
}

export function resolveMarketingRoute(pathname: string): MarketingRoute {
  const normalized = normalizeMarketingPathname(pathname);
  if (normalized === CLEANING_LANDING_SEO.pathname) {
    return "cleaning";
  }
  if (normalized === PRIVACY_POLICY_SEO.pathname) {
    return "privacy";
  }
  if (normalized === LANDING_INTERNAL_LINKS.faq) {
    return "faq";
  }
  if (normalized === LAUNCH_PROMOTION_LANDING_SEO.pathname) {
    return "launchPromotion";
  }
  return "home";
}