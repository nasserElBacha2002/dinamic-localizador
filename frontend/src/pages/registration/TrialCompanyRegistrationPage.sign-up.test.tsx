import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import React from "react";
import { installLayoutPolyfills } from "../../test/layout-polyfills";
import { mockApiModule } from "../../test/mock-api-module";
import { CONSENT_DENIED } from "../../analytics/gtag-consent-state";
import { installGtagSnippet, resetGtagSnippetForTests } from "../../analytics/gtag-snippet-dom";

installLayoutPolyfills();

const state: {
  submitStatus: "PENDING_EMAIL_VERIFICATION" | "ACTIVATED";
  verifyStatus: string;
} = {
  submitStatus: "PENDING_EMAIL_VERIFICATION",
  verifyStatus: "ACTIVATED",
};

mockApiModule(
  "api/public-trial-registration.api",
  {
    getPublicTrialRegistrationStatus: async () => ({ enabled: true, available: true }),
    getPublicTrialRegistrationOffer: async () => ({
      planDisplayName: "Prueba gratuita",
      tierDisplayName: "Hasta 10",
      amount: "0",
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "PROMOTIONAL",
      seatMin: 1,
      seatMax: 10,
      durationDays: 15,
      validatedAt: "2026-01-01T00:00:00.000Z",
    }),
    submitPublicTrialRegistration: async () => ({
      requestId: "req-8841",
      status: state.submitStatus,
      message: "Revisá ana@example.com",
      ownerEmailMasked: "a***@example.com",
      companyId: "company-9f3a",
    }),
    verifyPublicTrialRegistration: async () => ({
      status: state.verifyStatus,
      message: "Tu prueba gratuita está activa para ana@example.com",
      companyId: "company-9f3a",
    }),
    resendPublicTrialVerification: async () => ({ message: "Si el correo es válido, reenviamos las instrucciones." }),
  },
  [
    "getPublicTrialRegistrationStatus",
    "getPublicTrialRegistrationOffer",
    "submitPublicTrialRegistration",
    "verifyPublicTrialRegistration",
    "resendPublicTrialVerification",
  ],
);

let renderPage: typeof import("../../test/render-page").renderPage;
let TrialCompanyRegistrationPage: typeof import("./TrialCompanyRegistrationPage").TrialCompanyRegistrationPage;

before(async () => {
  ({ renderPage } = await import("../../test/render-page"));
  ({ TrialCompanyRegistrationPage } = await import("./TrialCompanyRegistrationPage"));
});

const SECRETS = ["sekret-token", "ana@example.com", "req-8841", "Acme Limpieza", "Ana Perez", "company-9f3a", "clave-unica-91"];

function commands(): unknown[][] {
  return (window.dataLayer ?? []).map((entry) => Array.from(entry as ArrayLike<unknown>));
}

function signUps(): unknown[][] {
  return commands().filter((command) => command[0] === "event" && command[1] === "sign_up");
}

function assertNoSecrets(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const secret of SECRETS) {
    assert.equal(serialized.includes(secret), false, secret);
  }
}

beforeEach(() => {
  state.submitStatus = "PENDING_EMAIL_VERIFICATION";
  state.verifyStatus = "ACTIVATED";
  localStorage.clear();
  resetGtagSnippetForTests();
  window.history.pushState(
    null,
    "",
    "/registro/verificar-prueba?token=sekret-token&requestId=req-8841&email=ana@example.com",
  );
  installGtagSnippet();
});

afterEach(() => {
  cleanup();
  resetGtagSnippetForTests();
});

function user() {
  return userEvent.setup({ document: globalThis.document });
}

async function fillCompany(view: ReturnType<typeof renderPage>) {
  await view.findByLabelText("Nombre de la empresa");
  const actor = user();
  await actor.type(view.getByLabelText("Nombre de la empresa"), "Acme Limpieza");
  await actor.type(view.getByLabelText("Nombre del administrador"), "Ana Perez");
  await actor.type(view.getByLabelText("Email del administrador"), "ana@example.com");
  return actor;
}

describe("sign_up de la prueba gratuita", () => {
  it("un clic o un pending no disparan sign_up", async () => {
    const view = renderPage(<TrialCompanyRegistrationPage />);
    const actor = await fillCompany(view);
    assert.equal(signUps().length, 0);
    await actor.click(view.getByRole("button", { name: "Solicitar prueba" }));
    await view.findByText(/Enviamos un enlace/i);
    assert.equal(signUps().length, 0);
    await actor.click(view.getByRole("button", { name: "Reenviar correo" }));
    await view.findByText(/reenviamos las instrucciones/i);
    assert.equal(signUps().length, 0);
    assert.equal(commands().some((command) => command[0] === "consent" && command[1] === "update"), false);
    assert.deepEqual(commands().find((command) => command[0] === "consent")?.[2], CONSENT_DENIED);
  });

  it("verificar sin ACTIVATED no dispara sign_up", async () => {
    state.verifyStatus = "PENDING_EMAIL_VERIFICATION";
    const view = renderPage(<TrialCompanyRegistrationPage />, {
      route: "/registro/verificar-prueba?token=sekret-token&requestId=req-8841",
    });
    await view.findByLabelText("Contraseña");
    const actor = user();
    await actor.type(view.getByLabelText("Contraseña"), "clave-unica-91");
    await actor.type(view.getByLabelText("Confirmar contraseña"), "clave-unica-91");
    await actor.click(view.getByRole("button", { name: "Activar prueba" }));
    await view.findByText(/quedado activada/i);
    assert.equal(signUps().length, 0);
  });

  it("un ACTIVATED en la verificación dispara un solo sign_up, sin PII y con consentimiento denied", async () => {
    const view = renderPage(<TrialCompanyRegistrationPage />, {
      route: "/registro/verificar-prueba?token=sekret-token&requestId=req-8841",
    });
    await view.findByLabelText("Contraseña");
    const actor = user();
    await actor.type(view.getByLabelText("Contraseña"), "clave-unica-91");
    await actor.type(view.getByLabelText("Confirmar contraseña"), "clave-unica-91");
    const button = view.getByRole("button", { name: "Activar prueba" });
    button.click();
    button.click();
    await view.findByRole("link", { name: "Ir al login" });
    await actor.click(view.getByRole("link", { name: "Ir al login" }));
    await waitFor(() => {
      assert.equal(signUps().length, 1);
    });
    const params = signUps()[0]?.[2] as Record<string, string>;
    assert.equal(params.method, "trial");
    assert.equal(params.page_location.includes("?"), false);
    assertNoSecrets(signUps());
    assert.equal(commands().some((command) => command[0] === "consent" && command[1] === "update"), false);
    assert.deepEqual(commands().find((command) => command[0] === "consent")?.[2], CONSENT_DENIED);
  });

  it("un submit que ya vuelve ACTIVATED dispara un solo sign_up sin PII", async () => {
    state.submitStatus = "ACTIVATED";
    const view = renderPage(<TrialCompanyRegistrationPage />);
    const actor = await fillCompany(view);
    await actor.click(view.getByRole("button", { name: "Solicitar prueba" }));
    await view.findByRole("link", { name: "Ir al login" });
    assert.equal(signUps().length, 1);
    assert.equal((signUps()[0]?.[2] as Record<string, string>).method, "trial");
    assertNoSecrets(signUps());
    assert.equal(view.queryByText(/Enviamos un enlace/i), null);
  });

  it("si gtag falla, la cuenta activada igual queda lista y no se reintenta el evento", async () => {
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args[0]);
    };
    window.gtag = () => {
      throw new Error("gtag down");
    };
    try {
      const view = renderPage(<TrialCompanyRegistrationPage />, {
        route: "/registro/verificar-prueba?token=sekret-token&requestId=req-8841",
      });
      await view.findByLabelText("Contraseña");
      const actor = user();
      await actor.type(view.getByLabelText("Contraseña"), "clave-unica-91");
      await actor.type(view.getByLabelText("Confirmar contraseña"), "clave-unica-91");
      await actor.click(view.getByRole("button", { name: "Activar prueba" }));
      await view.findByRole("link", { name: "Ir al login" });
      assert.equal(view.queryByText(/No pudimos activar la prueba/i), null);
      assert.equal(signUps().length, 0);
      assert.equal(errors.some((entry) => entry === "No se pudo medir sign_up"), true);
    } finally {
      console.error = original;
    }
  });
});
