import { COOKIE_CONSENT_STORAGE_KEY, type CookieConsentChoice } from "./cookie-consent-key";

export { COOKIE_CONSENT_STORAGE_KEY, type CookieConsentChoice };

const MEASUREMENT_COOKIE_NAME = /^(?:_ga|_ga_.+|_gcl_.+|li_[a-z0-9_]+)$/;

export function readCookieConsent(): CookieConsentChoice | null {
  try {
    const value = localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (value === "accepted" || value === "rejected") {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCookieConsent(choice: CookieConsentChoice): void {
  try {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, choice);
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
