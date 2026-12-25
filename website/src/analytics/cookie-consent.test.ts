import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import postcss from "postcss";
import { afterEach, beforeEach, describe, it } from "node:test";
import { resetCookieBannerForTests } from "./cookie-consent-banner";
import { COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent";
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

  it("usa una barra fija, compacta y con safe area en el breakpoint móvil", () => {
    startCookieConsent();

    const css = document.getElementById("dop-cookie-consent-style")?.textContent;
    assert.ok(css);
    const mobileRules = postcss.parse(css).nodes.find(
      (node) => node.type === "atrule" && node.name === "media" && node.params === "(max-width: 640px)",
    );
    assert.ok(mobileRules?.type === "atrule");

    const declarations = new Map<string, string>();
    mobileRules.walkDecls((declaration) => {
      if (declaration.parent?.type === "rule") {
        declarations.set(`${declaration.parent.selector} ${declaration.prop}`, declaration.value);
      }
    });
    assert.equal(declarations.get("#dop-cookie-banner position"), "fixed");
    assert.equal(declarations.get("#dop-cookie-banner inset"), "auto 0 0");
    assert.equal(declarations.get("#dop-cookie-banner padding-bottom"), "env(safe-area-inset-bottom)");
    assert.equal(declarations.get("#dop-cookie-banner .dop-consent__inner padding-block"), "0.5rem");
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
    assert.match(
      banner?.textContent ?? "",
      /Usamos Google Analytics por defecto para medir el sitio, con cookies de analítica\. Las cookies de Google Ads y el Insight Tag de LinkedIn se habilitan si aceptás\. Podés desactivar también las cookies de analítica eligiendo Rechazar\. Más info en la Política de privacidad\./,
    );
    const actions = [...(banner?.querySelectorAll("button") ?? [])];
    assert.deepEqual(
      actions.map((button) => button.textContent),
      ["Aceptar", "Rechazar"],
    );
    assert.equal(actions[0]?.className, actions[1]?.className);
    assert.equal(banner?.querySelector("a")?.getAttribute("href"), "/privacidad/");
    assert.match(document.getElementById("dop-cookie-consent-style")?.textContent ?? "", /position:\s*static/);
    assert.doesNotMatch(document.getElementById("dop-cookie-consent-style")?.textContent ?? "", /position:\s*fixed/);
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
