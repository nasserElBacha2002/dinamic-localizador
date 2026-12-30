import { COOKIE_CONSENT_STORAGE_KEY, LEGACY_COOKIE_CONSENT_STORAGE_KEY, type CookieConsentChoice } from "./cookie-consent-key";

export { COOKIE_CONSENT_STORAGE_KEY, type CookieConsentChoice };

const MEASUREMENT_COOKIE_NAME = /^(?:_ga|_ga_.+|_gcl_.+|li_[a-z0-9_]+)$/;

let rememberedCookieConsent: CookieConsentChoice | null = null;

export function rememberCookieConsentChoice(choice: CookieConsentChoice): void {
  rememberedCookieConsent = choice;
}

export function resetRememberedCookieConsentForTests(): void {
  rememberedCookieConsent = null;
}

export function readCookieConsent(): CookieConsentChoice | null {
  if (rememberedCookieConsent === "accepted" || rememberedCookieConsent === "rejected") {
    return rememberedCookieConsent;
  }
  let choice: CookieConsentChoice | null = null;
  try {
    const storage = localStorage;
    const canonical = storage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (canonical === "accepted" || canonical === "rejected") {
      choice = canonical;
      storage.removeItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY);
    } else {
      const legacy = storage.getItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY);
      if (legacy === "accepted" || legacy === "rejected") {
        choice = legacy;
        storage.setItem(COOKIE_CONSENT_STORAGE_KEY, legacy);
        storage.removeItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY);
      }
    }
  } catch {
    // Si falla la escritura, se conserva la elección leída para esta página.
  }
  return choice;
}

export function writeCookieConsent(choice: CookieConsentChoice): void {
  rememberCookieConsentChoice(choice);
  try {
    const storage = localStorage;
    storage.setItem(COOKIE_CONSENT_STORAGE_KEY, choice);
    storage.removeItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY);
  } catch {
    // La elección se aplica a esta página aunque no se pueda guardar.
  }
}

export function deleteMeasurementCookies(): string[] {
  if (typeof document === "undefined") {
    return [];
  }
  const names = [
    ...new Set(
      document.cookie
        .split(";")
        .map((part) => part.trim().split("=")[0] ?? "")
        .filter((name) => MEASUREMENT_COOKIE_NAME.test(name)),
    ),
  ];
  for (const name of names) {
    expireCookie(name);
  }
  return names;
}

function expireCookie(name: string): void {
  const expires = "Thu, 01 Jan 1970 00:00:00 GMT";
  const host = window.location.hostname;
  const domains = new Set<string>();
  if (host) {
    domains.add(host);
    const ip = /^\d+\.\d+\.\d+\.\d+$/.test(host);
    if (host !== "localhost" && !ip) {
      domains.add(`.${host}`);
      const labels = host.split(".");
      if (labels.length > 2) {
        domains.add(`.${labels.slice(-2).join(".")}`);
      }
    }
  }

  const write = (domain: string | null) => {
    const domainAttr = domain ? `; domain=${domain}` : "";
    document.cookie = `${name}=; expires=${expires}; path=/${domainAttr}`;
  };

  write(null);
  for (const domain of domains) {
    write(domain);
  }
}
