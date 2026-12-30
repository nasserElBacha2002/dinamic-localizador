import { captureInitialCampaign } from "./campaign-attribution";
import { readCookieConsent } from "./cookie-consent";

export const PROMOTION_REGISTRATION_PATH = "/registro/promocion";
export const ATTRIBUTION_SUPPRESSED_PARAM = "dop_attribution_suppressed";

const CTA_ORIGINS = new Set([
  "commercial_plan",
  "cleaning_hero",
  "launch_campaign",
  "security_hero",
  "facility_hero",
]);

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
const CLICK_ID_KEYS = ["gclid", "gbraid", "wbraid", "utm_id"] as const;

const ATTRIBUTION_QUERY_KEYS = new Set<string>([
  ...UTM_KEYS,
  ...CLICK_ID_KEYS,
  "cta_origin",
  "signup_landing_path",
  "signup_referrer_domain",
  "signup_source",
  "signup_medium",
  "signup_campaign",
  "signup_content",
  "signup_term",
  ATTRIBUTION_SUPPRESSED_PARAM,
]);

const PUBLIC_SITE_SUFFIXES = ["dinamicoperations.com"];

const SECURITY_EDITORIAL_PATH = "/casos-de-uso/gestion-de-empresas-de-seguridad-privada";
const FACILITY_EDITORIAL_PATH = "/casos-de-uso/gestion-de-servicios-de-mantenimiento";
const CLEANING_LANDING_PATH = "/software-empresas-limpieza";

let listenersRegistered = false;
let mutationObserver: MutationObserver | null = null;

function normalizePath(pathname: string): string {
  if (!pathname.startsWith("/")) {
    return "/";
  }
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

function safeLandingPath(pathname: string): string | undefined {
  const path = normalizePath(pathname);
  if (!path.startsWith("/") || path.includes("@") || path.includes("?") || path.length > 180) {
    return undefined;
  }
  return path;
}

function hostnameAllowedAsReferrer(hostname: string): string | undefined {
  const host = hostname.trim().toLowerCase().replace(/^www\./, "");
  if (!host || host === "localhost") {
    return undefined;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return undefined;
  }
  if (PUBLIC_SITE_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
    return undefined;
  }
  if (!/^[a-z0-9.-]+$/.test(host) || host.length > 128) {
    return undefined;
  }
  return host;
}

function externalReferrerDomain(): string | undefined {
  const ref = typeof document !== "undefined" ? document.referrer : "";
  if (!ref) {
    return undefined;
  }
  try {
    const url = new URL(ref);
    return hostnameAllowedAsReferrer(url.hostname);
  } catch {
    return undefined;
  }
}

function hasCampaignParams(params: URLSearchParams): boolean {
  return UTM_KEYS.some((key) => Boolean(params.get(key)));
}

function hasClickIds(params: URLSearchParams): boolean {
  return CLICK_ID_KEYS.some((key) => Boolean(params.get(key)));
}

function campaignAttributionParams(): URLSearchParams {
  const initial = captureInitialCampaign();
  const out = new URLSearchParams();
  for (const key of UTM_KEYS) {
    const value = initial.get(key);
    if (value) {
      out.set(key, value);
    }
  }
  if (hasClickIds(initial) && !hasCampaignParams(out)) {
    out.set("utm_source", "google");
    out.set("utm_medium", "cpc");
  }
  if (!hasCampaignParams(out) && !hasClickIds(initial)) {
    const referrer = externalReferrerDomain();
    if (referrer) {
      out.set("signup_referrer_domain", referrer);
    } else {
      out.set("signup_source", "direct");
    }
  }
  const landing = safeLandingPath(window.location.pathname);
  if (landing) {
    out.set("signup_landing_path", landing);
  }
  return out;
}

function readExplicitCtaOrigin(anchor: HTMLAnchorElement): string | null | undefined {
  let node: Element | null = anchor;
  while (node) {
    const explicit =
      node.getAttribute("data-cta-origin") ?? node.getAttribute("data-cta_origin");
    if (explicit !== null) {
      return CTA_ORIGINS.has(explicit) ? explicit : null;
    }
    node = node.parentElement;
  }
  return undefined;
}

function resolveCtaOriginFromDom(anchor: HTMLAnchorElement): string | undefined {
  const pagePath = normalizePath(window.location.pathname);
  if (pagePath === normalizePath(SECURITY_EDITORIAL_PATH)) {
    const inLaunchRoot = anchor.closest("#editorial-launch-offer-root");
    const inHero = anchor.closest("body.editorial header.hero");
    if (inLaunchRoot || inHero) {
      return "security_hero";
    }
  }
  if (pagePath === normalizePath(FACILITY_EDITORIAL_PATH)) {
    const inLaunchRoot = anchor.closest("#editorial-launch-offer-root");
    const inHero = anchor.closest("body.editorial header.hero");
    if (inLaunchRoot || inHero) {
      return "facility_hero";
    }
  }
  if (anchor.closest("#comercial")) {
    return "commercial_plan";
  }
  if (pagePath === normalizePath(CLEANING_LANDING_PATH)) {
    if (anchor.closest('section[aria-labelledby="cleaning-hero-title"]')) {
      return "cleaning_hero";
    }
  }
  if (anchor.closest('section[aria-labelledby="launch-promotion-title"]')) {
    return "launch_campaign";
  }
  return undefined;
}

function resolveCtaOrigin(anchor: HTMLAnchorElement): string | undefined {
  const explicit = readExplicitCtaOrigin(anchor);
  if (explicit === null) {
    return resolveCtaOriginFromDom(anchor);
  }
  if (typeof explicit === "string") {
    return explicit;
  }
  return resolveCtaOriginFromDom(anchor);
}

function isPromotionRegistrationUrl(url: URL): boolean {
  return normalizePath(url.pathname) === PROMOTION_REGISTRATION_PATH;
}

function promotionAnchors(root: ParentNode = document): HTMLAnchorElement[] {
  const anchors = root.querySelectorAll<HTMLAnchorElement>("a[href]");
  return Array.from(anchors).filter((anchor) => {
    try {
      return isPromotionRegistrationUrl(new URL(anchor.href, window.location.origin));
    } catch {
      return false;
    }
  });
}

function stripAttributionParams(params: URLSearchParams): void {
  const keysToRemove: string[] = [];
  params.forEach((_value, key) => {
    if (ATTRIBUTION_QUERY_KEYS.has(key)) {
      keysToRemove.push(key);
    }
  });
  for (const key of keysToRemove) {
    params.delete(key);
  }
}

export function decoratePromotionRegistrationAnchor(anchor: HTMLAnchorElement): void {
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.origin);
  } catch {
    return;
  }
  if (!isPromotionRegistrationUrl(url)) {
    return;
  }

  const consent = readCookieConsent();
  stripAttributionParams(url.searchParams);

  if (consent === "rejected") {
    url.searchParams.set(ATTRIBUTION_SUPPRESSED_PARAM, "1");
    anchor.href = url.toString();
    anchor.dataset.dopPromotionAttribution = "suppressed";
    return;
  }

  if (consent !== "accepted") {
    anchor.href = url.toString();
    return;
  }

  url.searchParams.delete(ATTRIBUTION_SUPPRESSED_PARAM);

  const campaign = campaignAttributionParams();
  campaign.forEach((value, key) => {
    if (key !== "gclid" && key !== "gbraid" && key !== "wbraid" && key !== "utm_id") {
      url.searchParams.set(key, value);
    }
  });

  const origin = resolveCtaOrigin(anchor);
  if (origin) {
    url.searchParams.set("cta_origin", origin);
  }

  anchor.href = url.toString();
  anchor.dataset.dopPromotionAttribution = "decorated";
}

export function redrawPromotionRegistrationLinks(root: ParentNode = document): void {
  for (const anchor of promotionAnchors(root)) {
    decoratePromotionRegistrationAnchor(anchor);
  }
}

function handlePromotionLinkEvent(event: Event): void {
  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }
  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) {
    return;
  }
  decoratePromotionRegistrationAnchor(anchor);
}

export function registerPromotionLinkAttribution(): void {
  if (listenersRegistered || typeof document === "undefined") {
    return;
  }
  listenersRegistered = true;

  const listenerOptions: AddEventListenerOptions = { capture: true };
  for (const eventName of ["click", "auxclick", "contextmenu"] as const) {
    document.addEventListener(eventName, handlePromotionLinkEvent, listenerOptions);
  }

  redrawPromotionRegistrationLinks();

  if (typeof MutationObserver !== "undefined") {
    mutationObserver = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (node instanceof HTMLAnchorElement) {
            decoratePromotionRegistrationAnchor(node);
          } else if (node instanceof HTMLElement) {
            redrawPromotionRegistrationLinks(node);
          }
        }
      }
    });
    mutationObserver.observe(document.documentElement, { childList: true, subtree: true });
  }
}

export function resetPromotionLinkAttributionForTests(): void {
  listenersRegistered = false;
  mutationObserver?.disconnect();
  mutationObserver = null;
}