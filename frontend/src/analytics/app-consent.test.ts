import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { CONSENT_DENIED as WebDenied, CONSENT_GRANTED as WebGranted } from "../../../website/src/analytics/gtag-consent-state.ts";
import { COOKIE_CONSENT_STORAGE_KEY as WebConsentKey } from "../../../website/src/analytics/cookie-consent-key.ts";
import { APP_PRIVACY_POLICY_URL, resetCookieBannerForTests } from "./cookie-consent-banner";
import { COOKIE_CONSENT_STORAGE_KEY } from "./cookie-consent";
import { startCookieConsent } from "./cookie-consent-controller";
import { CONSENT_DENIED, CONSENT_GRANTED } from "./gtag-consent-state";
import { installGtagSnippet, resetGtagSnippetForTests } from "./gtag-snippet-dom";
import { GA4_MEASUREMENT_ID, GTAG_SCRIPT_SRC, buildGtagHeadSnippet } from "./gtag-snippet";
import { gtagSnippetPlugin } from "../../vite-plugins/gtag-snippet-plugin.ts";

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const HOSTILE_PATH = "/registro/verificar-prueba?token=sekret-token&requestId=req-8841&email=ana@example.com";

function commands(): unknown[][] {
  return (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
}

function consentAndConfig(): unknown[][] {
  return commands().filter((command) => command[0] === "consent" || command[0] === "config" || command[0] === "set");
}

function filesUnder(root: string): string[] {
  if (!existsSync(root)) {
    return [];
  }
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === "dist" || entry === "coverage") {
        continue;
      }
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      found.push(path);
    }
  };
  walk(root);
  return found;
}

describe("consent mode de la app", () => {
  beforeEach(() => {
    localStorage.clear();
    document.cookie.split(";").forEach((part) => {
      const name = part.trim().split("=")[0];
      if (name) {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
      }
    });
    resetGtagSnippetForTests();
    resetCookieBannerForTests();
    document.body.innerHTML = "";
    document.body.style.paddingBottom = "";
    window.history.pushState(null, "", HOSTILE_PATH);
  });

  afterEach(() => {
    resetCookieBannerForTests();
    resetGtagSnippetForTests();
  });

  it("usa el mismo consentimiento y la misma clave que el sitio (denied = G100, granted = G111)", () => {
    assert.deepEqual(CONSENT_DENIED, WebDenied);
    assert.deepEqual(CONSENT_GRANTED, WebGranted);
    assert.equal(COOKIE_CONSENT_STORAGE_KEY, WebConsentKey);
    assert.equal(CONSENT_DENIED.ad_storage, "denied");
    assert.equal(CONSENT_DENIED.analytics_storage, "denied");
    assert.equal(CONSENT_GRANTED.ad_storage, "granted");
    assert.equal(CONSENT_GRANTED.analytics_storage, "granted");
  });

  it("el snippet va antes de gtag.js, con default denied y sin etiqueta de Ads ni de Systems", () => {
    const html = buildGtagHeadSnippet();
    const bootEnd = html.indexOf("</script>");
    assert.ok(bootEnd > 0);
    assert.ok(html.indexOf(GTAG_SCRIPT_SRC) > bootEnd);
    assert.ok(html.indexOf("consent','default'") < bootEnd);
    assert.ok(html.indexOf("ads_data_redaction") < bootEnd);
    assert.ok(html.indexOf("consent','update'") < html.indexOf(`'config',${JSON.stringify(GA4_MEASUREMENT_ID)}`));
    assert.equal(html.includes(GA4_MEASUREMENT_ID), true);
    assert.equal(html.includes("AW-"), false);
    assert.equal(html.includes("GTM-"), false);
    assert.equal(html.includes("allow_enhanced_conversions"), false);
    assert.equal(html.includes("'user_data'"), false);
    assert.equal(html.includes("\"user_data\""), false);
    assert.equal(html.includes("send_to"), false);
    assert.equal(html.includes("generate_lead"), false);
  });

  it("sin elección el default queda denied, no actualiza a granted y no escribe cookies", () => {
    installGtagSnippet();
    startCookieConsent();

    const sequence = consentAndConfig();
    assert.equal(sequence.some((command) => command[0] === "consent" && command[1] === "update"), false);
    assert.deepEqual(sequence[0]?.[2], CONSENT_DENIED);
    assert.deepEqual(sequence[1], ["set", "ads_data_redaction", true]);
    assert.deepEqual(
      sequence.filter((command) => command[0] === "config").map((command) => command[1]),
      [GA4_MEASUREMENT_ID],
    );
    const config = sequence.find((command) => command[0] === "config")?.[2] as Record<string, string>;
    assert.equal(config.page_path, "/registro/verificar-prueba");
    assert.equal(config.page_location.endsWith("/registro/verificar-prueba"), true);
    assert.equal(JSON.stringify(config).includes("sekret-token"), false);
    assert.equal(JSON.stringify(config).includes("ana@example.com"), false);
    assert.equal(JSON.stringify(config).includes("req-8841"), false);
    assert.equal(document.cookie.includes("_ga"), false);
    assert.equal(document.cookie.includes("_gcl"), false);

    const banner = document.getElementById("dop-cookie-banner");
    assert.equal(banner?.hidden, false);
    assert.match(banner?.textContent ?? "", /Solo guardamos cookies de medición si las aceptás/);
    const actions = [...(banner?.querySelectorAll("button") ?? [])];
    assert.deepEqual(
      actions.map((button) => button.textContent),
      ["Aceptar", "Rechazar"],
    );
    assert.equal(actions[0]?.className, actions[1]?.className);
    const link = banner?.querySelector("a");
    assert.equal(link?.getAttribute("href"), APP_PRIVACY_POLICY_URL);
    assert.equal(link?.getAttribute("rel"), "noopener noreferrer");
    assert.match(document.getElementById("dop-cookie-consent-style")?.textContent ?? "", /#dop-cookie-banner\s*\{[\s\S]*?position:\s*fixed/);
    assert.match(document.getElementById("dop-cookie-consent-style")?.textContent ?? "", /bottom:\s*0/);
  });

  it("con aceptación guardada actualiza a granted antes del config", () => {
    localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, "accepted");
    installGtagSnippet();
    startCookieConsent();

    const sequence = consentAndConfig();
    const updateAt = sequence.findIndex((command) => command[0] === "consent" && command[1] === "update");
    const configAt = sequence.findIndex((command) => command[0] === "config");
    assert.ok(updateAt >= 0 && updateAt < configAt);
    assert.deepEqual(sequence[updateAt]?.[2], CONSENT_GRANTED);
    assert.equal(document.getElementById("dop-cookie-banner")?.hidden ?? true, true);
  });

  it("rechazar actualiza a denied y borra cookies de medición", () => {
    document.cookie = "_ga=GA1.1.1.1; path=/";
    document.cookie = "_ga_1H3KHWMSHE=1; path=/";
    document.cookie = "_gcl_au=1; path=/";
    document.cookie = "dop_session=keep; path=/";
    installGtagSnippet();
    startCookieConsent();
    const reject = [...document.querySelectorAll<HTMLButtonElement>("#dop-cookie-banner button")].find(
      (button) => button.textContent === "Rechazar",
    );
    reject?.click();

    assert.equal(localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY), "rejected");
    assert.deepEqual(
      commands().filter((command) => command[0] === "consent" && command[1] === "update").at(-1)?.[2],
      CONSENT_DENIED,
    );
    assert.equal(document.cookie.includes("_ga"), false);
    assert.equal(document.cookie.includes("_gcl_"), false);
    assert.equal(document.cookie.includes("dop_session=keep"), true);
    const preferences = document.getElementById("dop-cookie-preferences");
    assert.equal(preferences?.hidden, false);
    preferences?.click();
    assert.equal(document.getElementById("dop-cookie-banner")?.hidden, false);
    assert.equal(document.getElementById("dop-cookie-preferences")?.hidden, true);
  });

  it("el shell inyecta el snippet una sola vez y arranca el consentimiento antes de la app", () => {
    const html = readFileSync(join(frontendRoot, "index.html"), "utf8");
    assert.equal(html.includes(GA4_MEASUREMENT_ID), false);
    assert.equal(html.includes("googletagmanager"), false);
    assert.ok(html.indexOf("/src/analytics/cookie-consent-bootstrap.ts") < html.indexOf("/src/main.tsx"));

    const hook = gtagSnippetPlugin().transformIndexHtml;
    assert.ok(hook && typeof hook === "object" && "handler" in hook);
    const handler = (hook as { handler: (source: string) => string }).handler;
    const once = handler(html);
    const twice = handler(once);
    assert.equal(twice.split("data-dop-gtag-loader").length - 1, 1);
    assert.ok(twice.indexOf("consent','default'") < twice.indexOf("</head>"));
    assert.equal(twice.includes("AW-"), false);
    assert.equal(twice.includes(GA4_MEASUREMENT_ID), true);
  });

  it("el measurement id de Operations queda solo en el cargador", () => {
    const forbidden = ["AW-18573101081", "AW-18609278201", "GTM-N7NS8Z47"];
    const hits: string[] = [];
    const files = [
      ...filesUnder(join(frontendRoot, "src")),
      ...filesUnder(join(frontendRoot, "vite-plugins")),
      join(frontendRoot, "index.html"),
      join(frontendRoot, "vite.config.ts"),
    ];
    for (const file of files) {
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) {
        continue;
      }
      const text = readFileSync(file, "utf8");
      if (forbidden.some((id) => text.includes(id)) || text.includes(GA4_MEASUREMENT_ID)) {
        hits.push(relative(frontendRoot, file));
      }
    }
    assert.deepEqual(hits, ["src/analytics/gtag-snippet.ts"]);
  });
});
