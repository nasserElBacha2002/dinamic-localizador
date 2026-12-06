import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { buildMeasurementPage, measurementPage } from "./measurement-page";
import { installGtagSnippet, resetGtagSnippetForTests } from "./gtag-snippet-dom";
import { trackTrialSignUp } from "./trial-sign-up";

const SECRETS = ["sekret-token", "ana@example.com", "req-8841", "Acme Limpieza", "company-9f3a", "clave-unica-91"];

function signUps(): unknown[][] {
  return (window.dataLayer ?? [])
    .map((entry) => Array.from(entry as ArrayLike<unknown>))
    .filter((command) => command[0] === "event" && command[1] === "sign_up");
}

describe("trackTrialSignUp", () => {
  beforeEach(() => {
    localStorage.clear();
    resetGtagSnippetForTests();
    window.history.pushState(
      null,
      "",
      "/registro/verificar-prueba?token=sekret-token&requestId=req-8841&email=ana@example.com#clave-unica-91",
    );
  });

  it("arma la página sin query, hash ni identificadores", () => {
    assert.deepEqual(
      buildMeasurementPage({
        pathname: "/registro/verificar-prueba",
        origin: "https://app.dinamicoperations.com",
        referrer: "https://user:pass@dinamicoperations.com/alta?email=ana@example.com&token=sekret-token",
      }),
      {
        page_path: "/registro/verificar-prueba",
        page_location: "https://app.dinamicoperations.com/registro/verificar-prueba",
        page_referrer: "https://dinamicoperations.com/alta",
      },
    );
    assert.equal(buildMeasurementPage({ pathname: "/ana@example.com", origin: "https://app.dinamicoperations.com" }).page_path, "/");
    assert.equal(
      buildMeasurementPage({
        pathname: "/employees/11111111-1111-4111-8111-111111111111/attendance/42",
        origin: "https://app.dinamicoperations.com",
      }).page_location,
      "https://app.dinamicoperations.com/employees/attendance",
    );
  });

  it("sin gtag no encola sign_up para enviarlo después", () => {
    trackTrialSignUp();
    installGtagSnippet();
    assert.equal(signUps().length, 0);
  });

  it("manda sign_up sin PII aunque la URL tenga token, email y requestId", () => {
    installGtagSnippet();
    trackTrialSignUp();
    assert.equal(signUps().length, 1);
    const params = signUps()[0]?.[2] as Record<string, string>;
    assert.equal(params.method, "trial");
    assert.equal(params.page_path, "/registro/verificar-prueba");
    assert.equal(params.page_location.includes("?"), false);
    assert.equal(Object.keys(params).sort().join(","), "method,page_location,page_path,page_referrer");
    const serialized = JSON.stringify(signUps());
    for (const secret of SECRETS) {
      assert.equal(serialized.includes(secret), false, secret);
    }
  });

  it("el config del snippet quita el id de la ruta y el query, igual que la página medida", () => {
    window.history.pushState(null, "", "/employees/11111111-1111-4111-8111-111111111111?token=sekret-token");
    installGtagSnippet();
    const config = (window.dataLayer ?? [])
      .map((entry) => Array.from(entry as ArrayLike<unknown>))
      .find((command) => command[0] === "config")?.[2] as Record<string, string>;
    const page = measurementPage();
    assert.equal(config.page_path, "/employees");
    assert.equal(config.page_path, page.page_path);
    assert.equal(config.page_location, page.page_location);
    assert.equal(JSON.stringify(config).includes("11111111"), false);
    assert.equal(JSON.stringify(config).includes("sekret-token"), false);
  });
});
