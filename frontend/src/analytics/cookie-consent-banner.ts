import type { CookieConsentChoice } from "./cookie-consent";

const BANNER_ID = "dop-cookie-banner";
const STYLE_ID = "dop-cookie-consent-style";
const PREFERENCES_ID = "dop-cookie-preferences";
export const APP_PRIVACY_POLICY_URL = "https://dinamicoperations.com/privacidad/";

const BANNER_CSS = `
#dop-cookie-banner {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 400;
  margin: 0;
  border-top: 1px solid #e9ecef;
  background: #fff;
  color: #082433;
  font-family: Inter, system-ui, sans-serif;
  font-size: 0.9375rem;
  line-height: 1.45;
}
#dop-cookie-banner[hidden] {
  display: none !important;
}
#dop-cookie-banner .dop-consent__inner {
  width: min(100% - 2rem, 72rem);
  margin-inline: auto;
  padding: 0.85rem 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.25rem;
}
#dop-cookie-banner p {
  margin: 0;
  max-width: 46rem;
}
#dop-cookie-banner a {
  color: #9b3800;
  font-weight: 600;
}
#dop-cookie-banner a:focus-visible,
#dop-cookie-banner .dop-consent__action:focus-visible,
#dop-cookie-preferences:focus-visible {
  outline: 2px solid #082433;
  outline-offset: 2px;
}
#dop-cookie-banner .dop-consent__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
#dop-cookie-banner .dop-consent__action,
#dop-cookie-preferences {
  appearance: none;
  box-sizing: border-box;
  margin: 0;
  border: 1px solid #082433;
  background: #fff;
  color: #082433;
  font: inherit;
  font-weight: 600;
  font-size: 0.9375rem;
  line-height: 1.2;
  padding: 0.55rem 1rem;
  min-height: 2.75rem;
  min-width: 7.5rem;
  border-radius: 999px;
  cursor: pointer;
}
#dop-cookie-banner .dop-consent__action:hover,
#dop-cookie-preferences:hover {
  background: #f6f8fa;
}
#dop-cookie-preferences {
  position: fixed;
  left: 0.75rem;
  bottom: 0.75rem;
  z-index: 400;
  min-width: 0;
  font-size: 0.8125rem;
  padding: 0.4rem 0.75rem;
  min-height: 2.25rem;
}
#dop-cookie-preferences[hidden] {
  display: none !important;
}
@media (max-width: 768px) {
  #dop-cookie-banner .dop-consent__actions {
    width: 100%;
  }
  #dop-cookie-banner .dop-consent__action {
    flex: 1 1 0;
  }
}
`;

let onChoice: ((choice: CookieConsentChoice) => void) | null = null;
let preferencesBound = false;
let preferencesListener: ((event: Event) => void) | null = null;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) {
    return;
  }
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = BANNER_CSS;
  document.head.appendChild(style);
}

function syncBodyOffset(banner: HTMLElement | null): void {
  if (!banner || banner.hidden) {
    document.body.style.paddingBottom = "";
    return;
  }
  const height = banner.getBoundingClientRect().height;
  document.body.style.paddingBottom = `${height > 0 ? height : 96}px`;
}

function createBanner(): HTMLElement {
  const banner = document.createElement("section");
  banner.id = BANNER_ID;
  banner.tabIndex = -1;
  banner.setAttribute("role", "region");
  banner.setAttribute("aria-label", "Aviso de cookies");

  const inner = document.createElement("div");
  inner.className = "dop-consent__inner";

  const copy = document.createElement("p");
  copy.append(
    document.createTextNode(
      "Usamos Google Analytics para medir la aplicación. Solo guardamos cookies de medición si las aceptás. Más info en la ",
    ),
  );
  const link = document.createElement("a");
  link.href = APP_PRIVACY_POLICY_URL;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Política de privacidad";
  copy.append(link, document.createTextNode("."));

  const actions = document.createElement("div");
  actions.className = "dop-consent__actions";
  actions.append(createChoiceButton("Aceptar", "accepted"), createChoiceButton("Rechazar", "rejected"));

  inner.append(copy, actions);
  banner.append(inner);
  document.body.insertBefore(banner, document.body.firstChild);
  return banner;
}

function createChoiceButton(label: string, choice: CookieConsentChoice): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dop-consent__action";
  button.textContent = label;
  button.addEventListener("click", () => {
    onChoice?.(choice);
  });
  return button;
}

function ensureBanner(): HTMLElement {
  return document.getElementById(BANNER_ID) ?? createBanner();
}

function ensurePreferencesButton(): HTMLElement {
  const existing = document.getElementById(PREFERENCES_ID);
  if (existing?.tagName === "BUTTON") {
    return existing;
  }
  const button = document.createElement("button");
  button.id = PREFERENCES_ID;
  button.type = "button";
  button.dataset.cookiePreferences = "";
  button.textContent = "Preferencias de cookies";
  document.body.append(button);
  return button;
}

export function initCookieBanner(choose: (choice: CookieConsentChoice) => void): void {
  onChoice = choose;
  ensureStyles();
  ensurePreferencesButton();
  if (preferencesBound) {
    return;
  }
  preferencesListener = (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest("[data-cookie-preferences]")) {
      return;
    }
    event.preventDefault();
    showCookieBanner({ focus: true });
  };
  document.addEventListener("click", preferencesListener);
  preferencesBound = true;
}

export function showCookieBanner(options: { focus: boolean }): void {
  ensureStyles();
  const banner = ensureBanner();
  banner.hidden = false;
  const preferences = document.getElementById(PREFERENCES_ID);
  if (preferences) {
    preferences.hidden = true;
  }
  syncBodyOffset(banner);
  if (!options.focus) {
    return;
  }
  banner.scrollIntoView({ block: "nearest" });
  banner.focus();
}

export function hideCookieBanner(): void {
  const banner = document.getElementById(BANNER_ID);
  if (banner) {
    banner.hidden = true;
  }
  const preferences = ensurePreferencesButton();
  preferences.hidden = false;
  syncBodyOffset(banner);
}

export function resetCookieBannerForTests(): void {
  if (preferencesListener) {
    document.removeEventListener("click", preferencesListener);
    preferencesListener = null;
  }
  onChoice = null;
  preferencesBound = false;
  document.body.style.paddingBottom = "";
  document.getElementById(BANNER_ID)?.remove();
  document.getElementById(PREFERENCES_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
}
