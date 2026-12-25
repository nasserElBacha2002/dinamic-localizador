import { EMPLOYEE_COUNT_RANGES } from "../content/landing-content";
import { GA4_MEASUREMENT_ID } from "./gtag-snippet";
import { trackLinkedInDemoRequestConversion } from "./linkedin-insight";

export type MarketingEventName =
  | "landing_view"
  | "cta_demo_click"
  | "cta_how_it_works_click"
  | "cta_register_plan_click"
  | "cta_trial_click"
  | "cta_launch_promotion_click"
  | "whatsapp_click"
  | "demo_form_start"
  | "demo_form_submitted";

export type MarketingEventPayload = Record<string, string | number | boolean | undefined>;

const CTA_ORIGINS = new Set([
  "header",
  "hero",
  "footer",
  "contact",
  "final",
  "cleaning_hero",
  "cleaning_footer_cta",
  "commercial_custom_plan",
  "commercial",
  "commercial_plan",
  "launch_campaign",
  "cleaning_hero",
  "post_video",
  "situations",
  "analytics",
  "form",
]);

const EMPLOYEE_RANGES = new Set<string>(EMPLOYEE_COUNT_RANGES.map((range) => range.value));

const PII_KEY = /name|email|phone|tel|company|empresa|ubicacion|location_text|service|website|message|comment|full/i;

let rememberedCtaOrigin = "form";
let demoFormStartSent = false;
let demoRequestSent = false;
let landingViewSent = false;

function gtagReady(): boolean {
  return typeof window.gtag === "function";
}

function allowOrigin(value: unknown): string | null {
  return typeof value === "string" && CTA_ORIGINS.has(value) ? value : null;
}

function allowEmployeeRange(value: unknown): string | null {
  return typeof value === "string" && EMPLOYEE_RANGES.has(value) ? value : null;
}

function pagePath(): string {
  if (typeof window === "undefined") {
    return "/";
  }
  const path = window.location.pathname;
  if (!path.startsWith("/") || path.includes("@") || path.includes("?") || path.length > 180) {
    return "/";
  }
  return path;
}

function send(eventName: string, params: Record<string, string>): void {
  for (const key of Object.keys(params)) {
    if (PII_KEY.test(key) || params[key]?.includes("@")) {
      return;
    }
  }
  window.gtag?.("event", eventName, params);
}

function rememberDemoOrigin(value: unknown): void {
  const origin = allowOrigin(value);
  if (origin && origin !== "form") {
    rememberedCtaOrigin = origin;
  }
}

/** Envía siempre que gtag esté instalado. El modo de consentimiento decide si la visita lleva cookies. */
export function trackMarketingEvent(name: MarketingEventName, payload?: MarketingEventPayload): void {
  if (import.meta.env?.DEV) {
    console.debug("[marketing]", name, payload ?? {});
  }

  if (name === "cta_demo_click") {
    rememberDemoOrigin(payload?.location);
  }

  if (!gtagReady()) {
    return;
  }

  const path = pagePath();
  const origin = allowOrigin(payload?.location) ?? allowOrigin(payload?.cta_origin) ?? rememberedCtaOrigin;

  switch (name) {
    case "landing_view":
      if (landingViewSent) {
        return;
      }
      landingViewSent = true;
      send("landing_view", { page_path: path });
      return;
    case "demo_form_start":
      if (demoFormStartSent) {
        return;
      }
      demoFormStartSent = true;
      send("demo_form_start", { page_path: path });
      return;
    case "demo_form_submitted": {
      if (demoRequestSent) {
        return;
      }
      demoRequestSent = true;
      const employeeRange = allowEmployeeRange(payload?.employee_range);
      const params: Record<string, string> = {
        page_path: path,
        cta_origin: allowOrigin(payload?.cta_origin) ?? rememberedCtaOrigin,
      };
      if (employeeRange) {
        params.employee_range = employeeRange;
      }
      send("demo_request", params);
      trackLinkedInDemoRequestConversion();
      return;
    }
    case "whatsapp_click":
      send(name, { page_path: path, cta_origin: origin, send_to: GA4_MEASUREMENT_ID });
      return;
    case "cta_demo_click":
    case "cta_how_it_works_click":
    case "cta_register_plan_click":
    case "cta_trial_click":
    case "cta_launch_promotion_click":
      send(name, {
        page_path: path,
        cta_origin: origin,
        ...(typeof payload?.promotionCode === "string" && /^[A-Z0-9_]+$/.test(payload.promotionCode)
          ? { promotion_code: payload.promotionCode }
          : {}),
      });
      return;
    default:
      return;
  }
}

export function trackWhatsAppContactClick(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest("a[data-whatsapp-contact]");
  const location = link?.getAttribute("data-whatsapp-contact");
  if (location === "hero" || location === "contact" || location === "footer") {
    trackMarketingEvent("whatsapp_click", { location });
  }
}

export function resetMarketingEventsForTests(): void {
  rememberedCtaOrigin = "form";
  demoFormStartSent = false;
  demoRequestSent = false;
  landingViewSent = false;
}
