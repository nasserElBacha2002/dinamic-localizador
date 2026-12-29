import type { CookieConsentChoice } from "./cookie-consent";

const BANNER_ID = "dop-cookie-banner";
const STYLE_ID = "dop-cookie-consent-style";
const MOBILE_QUERY = "(max-width: 640px)";
const BANNER_HEIGHT = "--dop-cookie-banner-height";
const BANNER_VISIBLE = "dop-cookie-banner-visible";

const BANNER_COPY_DESKTOP =
  "Usamos Google Analytics por defecto para medir el sitio, con cookies de analítica. Las cookies de Google Ads y el Insight Tag de LinkedIn se habilitan si aceptás. Podés desactivar también las cookies de analítica eligiendo Rechazar. Más info en la ";
const BANNER_COPY_MOBILE =
  "Analytics por defecto; Ads y LinkedIn si aceptás. Rechazar quita analítica. ";
/** Altura mínima táctil de botones en el breakpoint móvil fijo (640px). */
export const BANNER_MOBILE_ACTION_MIN_HEIGHT = "2.5rem";

const BANNER_CSS = `
#dop-cookie-banner {
  position: static;
  z-index: auto;
  margin: 0;
  border-bottom: 1px solid #e9ecef;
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
#dop-cookie-banner .dop-consent__copy--mobile {
  display: none;
}
#dop-cookie-banner a {
  color: #9b3800;
  font-weight: 600;
}
#dop-cookie-banner a:focus-visible,
#dop-cookie-banner .dop-consent__action:focus-visible {
  outline: 2px solid #082433;
  outline-offset: 2px;
}
#dop-cookie-banner .dop-consent__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
#dop-cookie-banner .dop-consent__action {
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
#dop-cookie-banner .dop-consent__action:hover {
  background: #f6f8fa;
}
@media (max-width: 768px) {
  #dop-cookie-banner .dop-consent__actions {
    width: 100%;
  }
  #dop-cookie-banner .dop-consent__action {
    flex: 1 1 0;
  }
}
@media ${MOBILE_QUERY} {
  html.${BANNER_VISIBLE} {
    scroll-padding-bottom: var(${BANNER_HEIGHT});
  }
  html.${BANNER_VISIBLE} body {
    padding-bottom: var(${BANNER_HEIGHT});
  }
  #dop-cookie-banner {
    position: fixed;
    inset: auto 0 0;
    z-index: 1000;
    border-top: 1px solid #e9ecef;
    border-bottom: 0;
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
    padding-bottom: env(safe-area-inset-bottom);
    font-size: 0.8125rem;
    line-height: 1.35;
  }
  #dop-cookie-banner .dop-consent__copy--desktop {
    display: none;
  }
  #dop-cookie-banner .dop-consent__copy--mobile {
    display: block;
    max-width: none;
  }
  #dop-cookie-banner .dop-consent__inner {
    flex-wrap: nowrap;
    align-items: center;
    padding-block: 0.625rem;
    gap: 0.375rem;
  }
  #dop-cookie-banner .dop-consent__copy--mobile {
    font-size: 0.6875rem;
    line-height: 1.2;
  }
  #dop-cookie-banner .dop-consent__privacy-link--mobile {
    white-space: nowrap;
  }
  #dop-cookie-banner .dop-consent__actions {
    width: auto;
    flex-direction: row;
    align-items: center;
    flex-wrap: nowrap;
    flex-shrink: 0;
    gap: 0.25rem;
  }
  #dop-cookie-banner .dop-consent__action {
    flex: 0 0 auto;
    min-width: 4.25rem;
    min-height: ${BANNER_MOBILE_ACTION_MIN_HEIGHT};
    padding: 0.3125rem 0.5rem;
    font-size: 0.6875rem;
    line-height: 1.2;
  }
}
`;

export { BANNER_COPY_DESKTOP, BANNER_COPY_MOBILE };

let onChoice: ((choice: CookieConsentChoice) => void) | null = null;
let preferencesBound = false;
let stopBannerSpacing: (() => void) | null = null;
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

function createBanner(): HTMLElement {
  const banner = document.createElement("section");
  banner.id = BANNER_ID;
  banner.tabIndex = -1;
  banner.setAttribute("role", "region");
  banner.setAttribute("aria-label", "Aviso de cookies");

  const inner = document.createElement("div");
  inner.className = "dop-consent__inner";

  const privacyLink = document.createElement("a");
  privacyLink.href = "/privacidad/";
  privacyLink.textContent = "Política de privacidad";

  const copyDesktop = document.createElement("p");
  copyDesktop.className = "dop-consent__copy dop-consent__copy--desktop";
  copyDesktop.append(document.createTextNode(BANNER_COPY_DESKTOP), privacyLink.cloneNode(true), document.createTextNode("."));

  const copyMobile = document.createElement("p");
  copyMobile.className = "dop-consent__copy dop-consent__copy--mobile";
  const mobilePrivacy = privacyLink.cloneNode(true) as HTMLAnchorElement;
  mobilePrivacy.className = "dop-consent__privacy-link--mobile";
  mobilePrivacy.textContent = "Privacidad";
  copyMobile.append(document.createTextNode(BANNER_COPY_MOBILE), mobilePrivacy, document.createTextNode("."));

  const actions = document.createElement("div");
  actions.className = "dop-consent__actions";
  actions.append(createChoiceButton("Aceptar", "accepted"), createChoiceButton("Rechazar", "rejected"));

  inner.append(copyDesktop, copyMobile, actions);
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

export function initCookieBanner(choose: (choice: CookieConsentChoice) => void): void {
  onChoice = choose;
  ensureStyles();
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

function trackBannerSpacing(banner: HTMLElement): void {
  if (stopBannerSpacing) {
    return;
  }

  const root = document.documentElement;
  const syncHeight = () => {
    if (!banner.hidden && banner.isConnected) {
      root.style.setProperty(BANNER_HEIGHT, `${Math.ceil(banner.getBoundingClientRect().height)}px`);
    }
  };

  const revealFocusedElement = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || banner.contains(target) || !window.matchMedia(MOBILE_QUERY).matches) {
      return;
    }
    const bounds = target.getBoundingClientRect();
    if (bounds.bottom > banner.getBoundingClientRect().top) {
      target.scrollIntoView({ block: "end" });
    }
  };

  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(syncHeight) : null;
  if (observer) {
    observer.observe(banner, { box: "border-box" });
  } else {
    window.addEventListener("resize", syncHeight);
  }
  document.addEventListener("focusin", revealFocusedElement);
  syncHeight();
  root.classList.add(BANNER_VISIBLE);

  stopBannerSpacing = () => {
    observer?.disconnect();
    window.removeEventListener("resize", syncHeight);
    document.removeEventListener("focusin", revealFocusedElement);
    root.classList.remove(BANNER_VISIBLE);
    root.style.removeProperty(BANNER_HEIGHT);
    stopBannerSpacing = null;
  };
}

export function showCookieBanner(options: { focus: boolean }): void {
  ensureStyles();
  const banner = ensureBanner();
  banner.hidden = false;
  trackBannerSpacing(banner);
  if (!options.focus) {
    return;
  }
  banner.scrollIntoView({ block: "nearest" });
  banner.focus();
}

export function hideCookieBanner(): void {
  stopBannerSpacing?.();
  const banner = document.getElementById(BANNER_ID);
  if (banner) {
    banner.hidden = true;
  }
}

export function resetCookieBannerForTests(): void {
  stopBannerSpacing?.();
  if (preferencesListener) {
    document.removeEventListener("click", preferencesListener);
    preferencesListener = null;
  }
  onChoice = null;
  preferencesBound = false;
  document.getElementById(BANNER_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
}
