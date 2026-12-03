import { measurementPage } from "./measurement-page";

const SIGN_UP_KEYS = ["method", "page_path", "page_location", "page_referrer"] as const;
const UNSAFE_VALUE = /[@?#&=]/;

function signUpPayloadIsSafe(params: Record<string, string>): boolean {
  const keys = Object.keys(params);
  if (keys.length !== SIGN_UP_KEYS.length || SIGN_UP_KEYS.some((key) => !Object.hasOwn(params, key))) {
    return false;
  }
  if (params.method !== "trial") {
    return false;
  }
  for (const key of SIGN_UP_KEYS) {
    const value = params[key] ?? "";
    if (UNSAFE_VALUE.test(value)) {
      return false;
    }
  }
  return true;
}

/** Alta de prueba activada. Sin PII: el modo de consentimiento decide las cookies. */
export function trackTrialSignUp(): void {
  if (typeof window.gtag !== "function") {
    return;
  }
  const page = measurementPage();
  if (!page.page_location) {
    return;
  }
  const params: Record<string, string> = {
    method: "trial",
    page_path: page.page_path,
    page_location: page.page_location,
    page_referrer: page.page_referrer,
  };
  if (!signUpPayloadIsSafe(params)) {
    return;
  }
  window.gtag("event", "sign_up", params);
}
