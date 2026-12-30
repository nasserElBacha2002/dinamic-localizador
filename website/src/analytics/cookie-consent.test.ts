import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import postcss from "postcss";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  BANNER_COPY_DESKTOP,
  BANNER_COPY_MOBILE,
  BANNER_MOBILE_ACTION_MIN_HEIGHT,
  hideCookieBanner,
  resetCookieBannerForTests,
  showCookieBanner,
} from "./cookie-consent-banner";
import {
  COOKIE_CONSENT_STORAGE_KEY,
  readCookieConsent,
  resetRememberedCookieConsentForTests,
  writeCookieConsent,
} from "./cookie-consent";
import { LEGACY_COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent-key";
import { startCookieConsent } from "./cookie-consent-controller";
import { CONSENT_DEFAULT, CONSENT_DENIED, CONSENT_GRANTED } from "./gtag-consent-state";
import { installGtagSnippet, resetGtagSnippetForTests } from "./gtag-snippet-dom";
import { GA4_MEASUREMENT_ID, GOOGLE_ADS_ID, GTAG_SCRIPT_SRC, buildGtagHeadSnippet } from "./gtag-snippet";
import { resetMarketingEventsForTests, trackMarketingEvent } from "./marketing-events";

function commands(): unknown[][] {
  return (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
}

function consentAndConfig(): unknown[][] {
  return commands().filter((command) => command[0] === "consent" || command[0] === "config" || command[0] === "set");
}

describe("cookie consent avanzado", () => {
  beforeEach(() => {
    localStorage.clear();
    window.sessionStorage.clear();
    resetRememberedCookieConsentForTests();
    window.history.replaceState(null, "", "/");
    document.cookie.split(";").forEach((part) => {
      const name = part.trim().split("=")[0];
      if (name) {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
      }
    });
    resetGtagSnippetForTests();
    resetMarketingEventsForTests();
    resetCookieBannerForTests();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    resetCookieBannerForTests();
    resetGtagSnippetForTests();
  });

  it("el snippet inline va antes de gtag.js, con default antes de los config y sin conversiones mejoradas", () => {
    const html = buildGtagHeadSnippet();
    const bootEnd = html.indexOf("</script>");
    const srcAt = html.indexOf(GTAG_SCRIPT_SRC);
    assert.ok(bootEnd > 0 && srcAt > bootEnd);
    assert.ok(html.indexOf("consent','default'") < bootEnd);
    assert.ok(html.indexOf("ads_data_redaction") < bootEnd);
    assert.ok(html.indexOf("consent','update'") < html.indexOf(`'config',${JSON.stringify(GA4_MEASUREMENT_ID)}`));
    assert.ok(html.includes(GOOGLE_ADS_ID));
    assert.equal(html.includes("allow_enhanced_conversions"), false);
    assert.equal(html.includes("'user_data'"), false);
    assert.equal(html.includes("\"user_data\""), false);
    assert.equal(html.includes("AW-18573101081"), false);
    assert.equal(html.includes("GTM-N7NS8Z47"), false);
    assert.equal(html.includes("generate_lead"), false);
    assert.equal(html.includes("send_to"), false);
  });

  for (const [canonical, legacy, choice, savedCanonical, savedLegacy] of [
      [null, null, null, null, null],
      ["accepted", null, "accepted", "accepted", null],
      ["rejected", null, "rejected", "rejected", null],
      [null, "accepted", "accepted", "accepted", null],
      [null, "rejected", "rejected", "rejected", null],
      ["accepted", "rejected", "accepted", "accepted", null],
      ["rejected", "accepted", "rejected", "rejected", null],
      ["rejected", "invalid", "rejected", "rejected", null],
      ["invalid", "rejected", "rejected", "rejected", null],
      ["invalid", "invalid", null, "invalid", "invalid"],
  ] as const) {
    for (const entryPoint of ["read", "head"] as const) {
      it(`migra desde ${entryPoint}: canónica=${canonical}, legacy=${legacy}`, () => {
        if (canonical !== null) localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, canonical);
        if (legacy !== null) localStorage.setItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY, legacy);
        window.history.replaceState(null, "", "/?gclid=TEST_MIGRATION");

        if (entryPoint === "read") assert.equal(readCookieConsent(), choice);
        for (let load = 0; load < 2; load++) {
          resetGtagSnippetForTests();
          installGtagSnippet();
          const sequence = consentAndConfig();
          const configAt = sequence.findIndex((command) => command[0] === "config");
          assert.ok(configAt >= 3);
          assert.deepEqual(sequence[0], ["consent", "default", CONSENT_DEFAULT]);
          assert.deepEqual(sequence.filter((command) => command[1] === "update"), choice === null
            ? []
            : [["consent", "update", choice === "accepted" ? CONSENT_GRANTED : CONSENT_DENIED]]);
          assert.equal(sequence.slice(configAt).some((command) => command[1] === "update"), false);
          assert.equal(readCookieConsent(), choice);
          assert.equal(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY), savedCanonical);
          assert.equal(localStorage.getItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY), savedLegacy);
          if (choice !== null) startCookieConsent();
          assert.equal(commands().some((command) => command[1] === "page_view"), false);
        }
      });
    }
  }

  it("guarda una elección explícita y elimina la clave legacy", () => {
    localStorage.setItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY, "accepted");
    writeCookieConsent("rejected");
    assert.equal(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY), "rejected");
    assert.equal(localStorage.getItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY), null);
  });

  for (const method of ["getItem", "setItem", "removeItem"] as const) {
    it(`tolera una excepción de localStorage.${method}`, (t) => {
      localStorage.setItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY, "rejected");
      t.mock.method(localStorage, method, () => { throw new Error("Storage unavailable"); });

      installGtagSnippet();
      assert.equal(readCookieConsent(), method === "getItem" ? null : "rejected");
      assert.doesNotThrow(() => writeCookieConsent("accepted"));
      assert.deepEqual(commands()[0], ["consent", "default", CONSENT_DEFAULT]);
      assert.equal(commands().filter((command) => command[0] === "config").length, 2);
      assert.equal(commands().some((command) => command[1] === "page_view"), false);
      if (method === "setItem") {
        assert.equal(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY), null);
        assert.equal(localStorage.getItem(LEGACY_COOKIE_CONSENT_STORAGE_KEY), "rejected");
      }
    });
  }

  it("usa una barra fija, compacta y con safe area en el breakpoint móvil", () => {
    startCookieConsent();

    const css = document.getElementById("dop-cookie-consent-style")?.textContent;
    assert.ok(css);
    const stylesheet = postcss.parse(css);
    const mobileRules = stylesheet.nodes.find(
      (node) => node.type === "atrule" && node.name === "media" && node.params === "(max-width: 640px)",
    );
    assert.ok(mobileRules?.type === "atrule");

    const styles = stylesheet.nodes.find(
      (node) => node.type === "rule" && node.selector === "#dop-cookie-banner",
    );
    assert.ok(styles?.type === "rule");
    const basePositions: string[] = [];
    styles.walkDecls("position", ({ value }) => { basePositions.push(value); });
    assert.deepEqual(basePositions, ["static"]);

    let fixedRules = 0;
    stylesheet.walkDecls("position", ({ parent, value }) => {
      if (value === "fixed") {
        assert.equal(parent?.type === "rule" && parent.selector, "#dop-cookie-banner");
        assert.equal(parent?.parent, mobileRules);
        fixedRules++;
      }
    });
    assert.equal(fixedRules, 1);

    const declarations = new Map<string, string>();
    mobileRules.walkDecls((declaration) => {
      if (declaration.parent?.type === "rule") {
        declarations.set(`${declaration.parent.selector} ${declaration.prop}`, declaration.value);
      }
    });
    assert.equal(declarations.get("#dop-cookie-banner position"), "fixed");
    assert.equal(declarations.get("#dop-cookie-banner inset"), "auto 0 0");
    assert.equal(declarations.get("#dop-cookie-banner padding-bottom"), "env(safe-area-inset-bottom)");
    assert.equal(declarations.get("#dop-cookie-banner .dop-consent__inner padding-block"), "0.625rem");
    assert.equal(declarations.get("#dop-cookie-banner .dop-consent__actions width"), "auto");
    assert.equal(declarations.get("#dop-cookie-banner .dop-consent__actions flex-direction"), "row");
    assert.equal(
      declarations.get("#dop-cookie-banner .dop-consent__action min-height"),
      BANNER_MOBILE_ACTION_MIN_HEIGHT,
    );
    assert.equal(BANNER_MOBILE_ACTION_MIN_HEIGHT, "2.5rem");
    assert.ok(2.5 * 16 >= 32, "min-height móvil debe ser al menos 32px (2.5rem @ 16px)");
    assert.equal(
      declarations.get("#dop-cookie-banner .dop-consent__privacy-link--mobile white-space"),
      "nowrap",
    );
    assert.equal(declarations.get("html.dop-cookie-banner-visible scroll-padding-bottom"), "var(--dop-cookie-banner-height)");
    assert.equal(declarations.get("html.dop-cookie-banner-visible body padding-bottom"), "var(--dop-cookie-banner-height)");
  });

  it("mide y limpia el espacio del banner al mostrar, redimensionar, ocultar y reabrir", (t) => {
    const originalObserver = globalThis.ResizeObserver;
    let observed = 0;
    let disconnected = 0;
    let notifyResize: () => void = () => assert.fail("El banner todavía no tiene observador");
    class TestResizeObserver {
      constructor(callback: () => void) {
        notifyResize = callback;
      }

      observe(target: Element, options: ResizeObserverOptions): void {
        assert.equal(target.id, "dop-cookie-banner");
        assert.deepEqual(options, { box: "border-box" });
        observed++;
      }

      disconnect(): void {
        disconnected++;
      }
    }
    globalThis.ResizeObserver = TestResizeObserver as unknown as typeof ResizeObserver;
    t.after(() => {
      resetCookieBannerForTests();
      globalThis.ResizeObserver = originalObserver;
    });

    let height = 126;
    const getBounds = HTMLElement.prototype.getBoundingClientRect;
    t.mock.method(HTMLElement.prototype, "getBoundingClientRect", function (this: HTMLElement) {
      const bounds = getBounds.call(this);
      if (this.id === "dop-cookie-banner") {
        Object.defineProperty(bounds, "height", { value: height });
      }
      return bounds;
    });

    const root = document.documentElement;
    const spacing = () => root.style.getPropertyValue("--dop-cookie-banner-height");
    const spacingEnabled = () => root.classList.contains("dop-cookie-banner-visible");
    showCookieBanner({ focus: false });
    showCookieBanner({ focus: false });
    assert.equal(observed, 1);
    assert.equal(spacingEnabled(), true);
    assert.equal(spacing(), "126px");

    height = 154;
    notifyResize();
    assert.equal(spacing(), "154px");

    hideCookieBanner();
    assert.equal(disconnected, 1);
    assert.equal(spacingEnabled(), false);
    assert.equal(spacing(), "");
    notifyResize();
    assert.equal(spacing(), "");

    height = 108;
    showCookieBanner({ focus: false });
    assert.equal(observed, 2);
    assert.equal(spacingEnabled(), true);
    assert.equal(spacing(), "108px");

    resetCookieBannerForTests();
    assert.equal(disconnected, 2);
    assert.equal(spacingEnabled(), false);
    assert.equal(spacing(), "");
  });

  it("sin elección concede analítica, deniega publicidad y no ejecuta un update", () => {
    installGtagSnippet();
    startCookieConsent();
    trackMarketingEvent("demo_form_submitted", { employee_range: "1-25", email: "ana@empresa.com" });

    const script = document.querySelector('script[data-dop-gtag="1"]');
    assert.equal(script?.getAttribute("src"), GTAG_SCRIPT_SRC);
    const sequence = consentAndConfig();
    assert.equal(sequence.some((command) => command[0] === "consent" && command[1] === "update"), false);
    assert.deepEqual(sequence[0]?.[2], CONSENT_DEFAULT);
    assert.deepEqual(sequence[1], ["set", "ads_data_redaction", true]);
    assert.deepEqual(sequence[2], ["set", "url_passthrough", true]);
    assert.deepEqual(
      sequence.filter((command) => command[0] === "config").map((command) => command[1]),
      [GA4_MEASUREMENT_ID, GOOGLE_ADS_ID],
    );
    assert.equal(document.cookie.includes("_gcl"), false);

    const banner = document.getElementById("dop-cookie-banner");
    assert.equal(banner?.hidden, false);
    const desktopCopy = banner?.querySelector(".dop-consent__copy--desktop");
    assert.match(
      desktopCopy?.textContent ?? "",
      new RegExp(
        `${BANNER_COPY_DESKTOP.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}Política de privacidad\\.`,
      ),
    );
    const mobileCopy = banner?.querySelector(".dop-consent__copy--mobile");
    assert.equal(
      mobileCopy?.textContent ?? "",
      `${BANNER_COPY_MOBILE}Privacidad.`,
    );
    assert.match(
      mobileCopy?.textContent ?? "",
      new RegExp(`${BANNER_COPY_MOBILE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}Privacidad\\.`),
    );
    const actions = [...(banner?.querySelectorAll("button") ?? [])];
    assert.deepEqual(
      actions.map((button) => button.textContent),
      ["Aceptar", "Rechazar"],
    );
    assert.equal(actions[0]?.className, actions[1]?.className);
    assert.equal(banner?.querySelector("a")?.getAttribute("href"), "/privacidad/");
  });

  it("con rechazo guardado no concede y el clic en Rechazar niega y borra cookies", () => {
    document.cookie = "_ga=GA1.1.1.1; path=/";
    document.cookie = "_ga_1H3KHWMSHE=1; path=/";
    document.cookie = "_gcl_au=1; path=/";
    document.cookie = "dop_session=keep; path=/";
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "rejected");
    installGtagSnippet();
    startCookieConsent();

    assert.equal(
      consentAndConfig().some(
        (command) =>
          command[0] === "consent" &&
          command[1] === "update" &&
          JSON.stringify(command[2]) === JSON.stringify(CONSENT_GRANTED),
      ),
      false,
    );
    assert.equal(document.getElementById("dop-cookie-banner")?.hidden ?? true, true);

    const sequence = consentAndConfig();
    const configAt = sequence.findIndex((command) => command[0] === "config");
    assert.deepEqual(sequence.slice(0, configAt).filter((command) => command[1] === "update"), [
      ["consent", "update", CONSENT_DENIED],
    ]);

    const opener = document.createElement("button");
    opener.type = "button";
    opener.dataset.cookiePreferences = "";
    opener.textContent = "Preferencias de cookies";
    document.body.append(opener);
    opener.click();
    const reject = [...document.querySelectorAll<HTMLButtonElement>("#dop-cookie-banner button")].find(
      (button) => button.textContent === "Rechazar",
    );
    reject?.click();

    const updates = commands().filter((command) => command[0] === "consent" && command[1] === "update");
    assert.deepEqual(updates.at(-1)?.[2], CONSENT_DENIED);
    assert.equal(document.cookie.includes("_ga"), false);
    assert.equal(document.cookie.includes("_gcl_"), false);
    assert.equal(document.cookie.includes("dop_session=keep"), true);
  });

  it("con aceptación guardada actualiza a granted antes de los config", () => {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    installGtagSnippet();
    startCookieConsent();

    const sequence = consentAndConfig();
    const updateAt = sequence.findIndex((command) => command[0] === "consent" && command[1] === "update");
    const configAt = sequence.findIndex((command) => command[0] === "config");
    assert.ok(updateAt >= 0 && updateAt < configAt);
    assert.deepEqual(sequence[updateAt]?.[2], CONSENT_GRANTED);
    assert.equal(document.getElementById("dop-cookie-banner")?.hidden ?? true, true);
    assert.equal(document.querySelectorAll('script[data-dop-gtag="1"]').length, 1);
    document.querySelector<HTMLButtonElement>("#dop-cookie-banner button")?.click();
    assert.equal(commands().some((command) => command[1] === "page_view"), false);
  });

  it("reenvía la URL completa una vez, después de consent update", () => {
    window.history.replaceState(null, "", "/?gclid=TEST_X&utm_source=google&utm_medium=cpc&utm_campaign=test_x&page=2");
    installGtagSnippet();
    startCookieConsent();

    const accept = document.querySelector<HTMLButtonElement>("#dop-cookie-banner button");
    accept?.click();
    accept?.click();

    const sequence = commands();
    const pageViewAt = sequence.findIndex((command) => command[1] === "page_view");
    assert.deepEqual(sequence[pageViewAt - 1], ["consent", "update", CONSENT_GRANTED]);
    assert.deepEqual(sequence.filter((command) => command[1] === "page_view"), [
      ["event", "page_view", { send_to: GA4_MEASUREMENT_ID, page_location: window.location.href }],
    ]);
  });

  it("recupera la campaña inicial en otra página y conserva la query actual", () => {
    const query = "utm_source=google&utm_medium=cpc&utm_campaign=test_x&utm_content=a&utm_term=b&utm_id=c&gclid=TEST_X&gbraid=d&wbraid=e";
    window.history.replaceState(null, "", `/?${query}&unrelated=original`);
    installGtagSnippet();
    startCookieConsent();

    resetCookieBannerForTests();
    resetGtagSnippetForTests();
    window.history.replaceState(null, "", "/blog/?page=2");
    installGtagSnippet();
    startCookieConsent();
    document.querySelector<HTMLButtonElement>("#dop-cookie-banner button")?.click();

    const event = commands().find((command) => command[1] === "page_view");
    assert.deepEqual(event?.[2], {
      send_to: GA4_MEASUREMENT_ID,
      page_location: `http://localhost/blog/?page=2&${query}`,
    });
  });

  it("aceptar y después rechazar actualiza el consentimiento y borra las cookies", () => {
    installGtagSnippet();
    startCookieConsent();
    document.querySelector<HTMLButtonElement>("#dop-cookie-banner button")?.click();
    document.cookie = "_ga=GA1.1.9.9; path=/";
    document.cookie = "_gcl_aw=1; path=/";

    assert.equal(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY), "accepted");
    assert.deepEqual(
      commands().filter((command) => command[0] === "consent" && command[1] === "update").at(-1)?.[2],
      CONSENT_GRANTED,
    );

    const opener = document.createElement("button");
    opener.type = "button";
    opener.dataset.cookiePreferences = "";
    document.body.append(opener);
    opener.click();
    [...document.querySelectorAll<HTMLButtonElement>("#dop-cookie-banner button")]
      .find((button) => button.textContent === "Rechazar")
      ?.click();

    assert.equal(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY), "rejected");
    assert.deepEqual(
      commands().filter((command) => command[0] === "consent" && command[1] === "update").at(-1)?.[2],
      CONSENT_DENIED,
    );
    assert.equal(document.cookie.includes("_ga"), false);
    assert.equal(document.cookie.includes("_gcl_"), false);
  });
});
