import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import { installLayoutPolyfills } from "../../test/layout-polyfills";
import { mockApiModule } from "../../test/mock-api-module";

installLayoutPolyfills();

const state: {
  verifyStatus: string;
  verifyError: Error | null;
  resendCalls: number;
} = {
  verifyStatus: "ACTIVATED",
  verifyError: null,
  resendCalls: 0,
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
      requestId: "req-1",
      status: "PENDING_EMAIL_VERIFICATION",
      message: "Revisá tu correo",
      ownerEmailMasked: "a***@example.com",
    }),
    verifyPublicTrialRegistration: async () => {
      if (state.verifyError) {
        throw state.verifyError;
      }
      return {
        status: state.verifyStatus,
        message: state.verifyStatus === "ACTIVATED" ? "Tu prueba gratuita está activa." : "Pendiente",
        companyId: "company-1",
      };
    },
    resendPublicTrialVerification: async () => {
      state.resendCalls += 1;
      return { message: "Si el correo es válido, reenviamos las instrucciones." };
    },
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

afterEach(() => {
  cleanup();
  state.verifyStatus = "ACTIVATED";
  state.verifyError = null;
  state.resendCalls = 0;
});

function user() {
  return userEvent.setup({ document: globalThis.document });
}

describe("TrialCompanyRegistrationPage activation", () => {
  it("walks the form into verification pending and resend", async () => {
    const view = renderPage(<TrialCompanyRegistrationPage />);
    await view.findByLabelText("Nombre de la empresa");
    const actor = user();
    await actor.type(view.getByLabelText("Nombre de la empresa"), "Acme");
    assert.equal(view.queryByLabelText("CUIT"), null);
    await actor.type(view.getByLabelText("Nombre del administrador"), "Ana Perez");
    await actor.type(view.getByLabelText("Email del administrador"), "ana@example.com");
    await actor.click(view.getByRole("button", { name: "Solicitar prueba" }));
    await view.findByText(/Enviamos un enlace/i);
    await actor.click(view.getByRole("button", { name: "Reenviar correo" }));
    await waitFor(() => {
      assert.equal(state.resendCalls, 1);
    });
    assert.equal(view.queryByRole("link", { name: "Ir al login" }), null);
  });

  it("shows success only after ACTIVATED and links to login", async () => {
    const view = renderPage(<TrialCompanyRegistrationPage />, {
      route: "/registro/verificar-prueba?token=abc&requestId=req-1",
    });
    await view.findByLabelText("Contraseña");
    const actor = user();
    await actor.type(view.getByLabelText("Contraseña"), "secreta12");
    await actor.type(view.getByLabelText("Confirmar contraseña"), "secreta12");
    await actor.click(view.getByRole("button", { name: "Activar prueba" }));
    await view.findByRole("link", { name: "Ir al login" });
    assert.match(view.getByText(/está activa/i).textContent ?? "", /activa/);
  });

  it("does not show success when activation is not ACTIVATED", async () => {
    state.verifyStatus = "PENDING_EMAIL_VERIFICATION";
    const view = renderPage(<TrialCompanyRegistrationPage />, {
      route: "/registro/verificar-prueba?token=abc&requestId=req-1",
    });
    await view.findByLabelText("Contraseña");
    const actor = user();
    await actor.type(view.getByLabelText("Contraseña"), "secreta12");
    await actor.type(view.getByLabelText("Confirmar contraseña"), "secreta12");
    await actor.click(view.getByRole("button", { name: "Activar prueba" }));
    await waitFor(() => {
      assert.match(view.container.textContent ?? "", /quedado activada/i);
    });
    assert.equal(view.queryByRole("link", { name: "Ir al login" }), null);
  });

  it("shows an expired verification error and keeps resend available after a failed activation", async () => {
    state.verifyError = new Error("El enlace de verificación venció.");
    const view = renderPage(<TrialCompanyRegistrationPage />, {
      route: "/registro/verificar-prueba?token=expired&requestId=req-1",
    });
    await view.findByLabelText("Contraseña");
    const actor = user();
    await actor.type(view.getByLabelText("Contraseña"), "secreta12");
    await actor.type(view.getByLabelText("Confirmar contraseña"), "secreta12");
    await actor.click(view.getByRole("button", { name: "Activar prueba" }));
    await view.findByText(/enlace de verificación venció/i);
    await actor.type(view.getByLabelText("Email para reenviar"), "ana@example.com");
    await actor.click(view.getByRole("button", { name: "Reenviar correo" }));
    await waitFor(() => {
      assert.equal(state.resendCalls, 1);
    });
    assert.equal(view.queryByRole("link", { name: "Ir al login" }), null);
  });
});
