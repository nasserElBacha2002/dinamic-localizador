/**
 * DIN-465 R3 — RTL interaction coverage for public registration checkout (mocked HTTP).
 * mock.module must run before CompanyRegistrationPage loads its hook graph.
 */
import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import { installLayoutPolyfills } from "../../test/layout-polyfills";

installLayoutPolyfills();

import assert from "node:assert/strict";
import { cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import { ApiError } from "../../utils/errors";
import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mockApiModule } from "../../test/mock-api-module";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
import type { ValidatedPublicCommercialOffer } from "../../types/public-commercial";

const PLAN_ID = "11111111-1111-1111-1111-111111111111";
const TIER_ID = "22222222-2222-2222-2222-222222222222";
const PRICE_ID = "33333333-3333-3333-3333-333333333333";
const VALIDATED_AT = "2026-06-01T12:00:00.000Z";

const catalogPayload = {
  asOf: VALIDATED_AT,
  plans: [
    {
      planId: PLAN_ID,
      planKind: "STANDARD" as const,
      sortOrder: 1,
      displayName: "Plan estándar",
      description: null,
      tiers: [
        {
          tierId: TIER_ID,
          sortOrder: 1,
          displayName: "Equipo",
          seatMin: 1,
          seatMax: 50,
          priceOptions: [
            {
              priceId: PRICE_ID,
              amount: "300.000000",
              currency: "USD",
              billingPeriod: "MONTHLY" as const,
              priceKind: "REGULAR" as const,
              promotional: false,
              effectiveTo: null,
            },
          ],
        },
      ],
    },
  ],
};

const baseValidatedOffer: ValidatedPublicCommercialOffer = {
  billingPlanId: PLAN_ID,
  billingPlanTierId: TIER_ID,
  billingPlanPriceId: PRICE_ID,
  planDisplayName: "Plan estándar",
  tierDisplayName: "Equipo",
  amount: "300.000000",
  currency: "USD",
  billingPeriod: "MONTHLY",
  priceKind: "REGULAR",
  promotional: false,
  seatMin: 1,
  seatMax: 50,
  validatedAt: VALIDATED_AT,
};

let failRevalidationAfterPriceChange = false;

let checkoutCalls = 0;
let validationCalls = 0;
let checkoutInputs: Array<{ registrationRequestKey: string; confirmedCommercialReview: { amount: string } }> =
  [];
let failCheckoutWithPriceChange = false;
let priceChangeAlreadyHandled = false;

const publicCommercialExports = [
  "getPublicCommercialCatalog",
  "getPublicCheckoutSimulationCapabilities",
  "validatePublicCommercialOffer",
  "toConfirmedCommercialReview",
  "submitPublicCompanyRegistrationCheckout",
  "resendPublicRegistrationVerification",
  "completePublicRegistrationAccess",
] as const;

mock.module(pathToFileURL(path.join(srcRoot, "hooks/usePublicCommercialCatalog.ts")).href, {
  namedExports: {
    publicCommercialCatalogQueryKey: ["public-commercial-catalog"],
    usePublicCommercialCatalog: () => ({
      isLoading: false,
      isError: false,
      isFetching: false,
      data: catalogPayload,
    }),
  },
});

mockApiModule(
  "api/public-commercial.api",
  {
    getPublicCommercialCatalog: async () => catalogPayload,
    getPublicCheckoutSimulationCapabilities: async () => ({
      enabled: true,
      checkoutEnabled: true,
      simulationEnabled: true,
      bankTransferEnabled: false,
      paymentModality: "SIMULATION" as const,
      bankInstructions: null,
      registrationTermsText: "Términos de ejemplo",
      registrationTermsFingerprint: "f".repeat(64),
      initialObligationDueCalendarDays: 7,
    }),
    validatePublicCommercialOffer: async () => {
      validationCalls += 1;
      if (failRevalidationAfterPriceChange && validationCalls > 1) {
        throw new ApiError("Oferta no disponible", "PUBLIC_OFFER_PRICE_UNAVAILABLE", 409);
      }
      if (failCheckoutWithPriceChange && validationCalls > 1) {
        return {
          ...baseValidatedOffer,
          amount: "350.000000",
          validatedAt: "2026-06-01T13:00:00.000Z",
        };
      }
      return baseValidatedOffer;
    },
    toConfirmedCommercialReview: (offer: ValidatedPublicCommercialOffer) => ({
      billingPlanId: offer.billingPlanId,
      billingPlanTierId: offer.billingPlanTierId,
      billingPlanPriceId: offer.billingPlanPriceId,
      amount: offer.amount,
      currency: offer.currency,
      billingPeriod: offer.billingPeriod,
      priceKind: offer.priceKind,
      seatMin: offer.seatMin,
      seatMax: offer.seatMax,
      validatedAt: offer.validatedAt,
    }),
    submitPublicCompanyRegistrationCheckout: async (input) => {
      checkoutInputs.push({
        registrationRequestKey: input.registrationRequestKey,
        confirmedCommercialReview: { amount: input.confirmedCommercialReview.amount },
      });
      checkoutCalls += 1;
      if (failCheckoutWithPriceChange && !priceChangeAlreadyHandled) {
        throw new ApiError(
          "Las condiciones comerciales cambiaron.",
          "PUBLIC_OFFER_PRICE_CHANGED",
          409,
        );
      }
      return {
        message: "Activamos Empresa Demo.",
        requestId: "req-1",
        status: "ACTIVATED" as const,
        pendingSteps: ["Verificá tu correo."],
      };
    },
    resendPublicRegistrationVerification: async () => ({ message: "ok", emailSent: true }),
    completePublicRegistrationAccess: async () => ({
      message: "ok",
      ownerEmailMasked: "ow***@demo.test",
      registrationRequestId: "req-1",
      pendingSteps: [],
      emailResent: false,
    }),
  },
  publicCommercialExports,
);

let renderPage: typeof import("../../test/render-page").renderPage;
let clearActiveTestQueryClients: typeof import("../../test/render-page").clearActiveTestQueryClients;
let CompanyRegistrationPage: React.ComponentType;

const renderRegistration = () =>
  renderPage(<CompanyRegistrationPage />, {
    route: `/registro?planId=${PLAN_ID}&tierId=${TIER_ID}&priceId=${PRICE_ID}`,
    initialEntries: [`/registro?planId=${PLAN_ID}&tierId=${TIER_ID}&priceId=${PRICE_ID}`],
    auth: {
      isAuthenticated: false,
      isLoading: false,
      user: null,
      token: null,
    },
  });

const walkToReview = async (view: ReturnType<typeof renderRegistration>) => {
  const user = userEvent.setup({ document: globalThis.document });
  await waitFor(() => view.getByRole("button", { name: /^continuar$/i }));
  await user.click(view.getByRole("button", { name: /^continuar$/i }));
  await user.type(view.getByLabelText(/nombre de la empresa/i), "Empresa Demo");
  await user.click(view.getByRole("button", { name: /^continuar$/i }));
  await user.type(view.getByLabelText(/nombre del administrador/i), "Dueño Demo");
  await user.type(view.getByLabelText(/email del administrador/i), "owner@demo.test");
  await user.type(view.getByLabelText(/^contraseña$/i), "SecurePass-12");
  await user.type(view.getByLabelText(/confirmar contraseña/i), "SecurePass-12");
  await user.click(view.getByRole("button", { name: /revisar solicitud/i }));
  await waitFor(() => view.getByRole("button", { name: /ir al checkout/i }));
  return user;
};

before(async () => {
  ({ renderPage, clearActiveTestQueryClients } = await import("../../test/render-page"));
  ({ CompanyRegistrationPage } = await import("./CompanyRegistrationPage"));
});

afterEach(() => {
  cleanup();
  clearActiveTestQueryClients();
  checkoutCalls = 0;
  validationCalls = 0;
  checkoutInputs = [];
  failCheckoutWithPriceChange = false;
  failRevalidationAfterPriceChange = false;
  priceChangeAlreadyHandled = false;
});

describe("CompanyRegistrationPage checkout interactions", () => {
  it("walks plan selection through review and shows validated commercial amount", async () => {
    const view = renderRegistration();
    const user = await walkToReview(view);
    assert.match(view.container.textContent ?? "", /300\.000000|300/);
    await user.click(view.getByRole("button", { name: /ir al checkout/i }));
    await waitFor(() => view.getByRole("button", { name: /simular compra aprobada/i }));
    assert.equal(checkoutCalls, 0);
  });

  it("returns to review after PUBLIC_OFFER_PRICE_CHANGED and requires explicit reconfirmation before second checkout", async () => {
    failCheckoutWithPriceChange = true;
    const view = renderRegistration();
    const user = await walkToReview(view);
    await user.click(view.getByRole("button", { name: /ir al checkout/i }));
    await waitFor(() => view.getByRole("button", { name: /simular compra aprobada/i }));
    await user.click(view.getByRole("button", { name: /simular compra aprobada/i }));
    await waitFor(() => {
      assert.ok(view.getAllByText(/condiciones comerciales/i).length > 0);
    });
    priceChangeAlreadyHandled = true;
    assert.equal(checkoutCalls, 1);
    assert.ok(validationCalls >= 2);
    assert.match(view.container.textContent ?? "", /350/);
    await user.click(view.getByRole("button", { name: /ir al checkout/i }));
    await waitFor(() => view.getByRole("button", { name: /simular compra aprobada/i }));
    await user.click(view.getByRole("button", { name: /simular compra aprobada/i }));
    await waitFor(() => view.getByText(/checkout completado/i));
    assert.equal(checkoutCalls, 2);
    assert.equal(checkoutInputs.length, 2);
    const keyA = checkoutInputs[0]!.registrationRequestKey;
    const keyB = checkoutInputs[1]!.registrationRequestKey;
    assert.equal(keyA, keyB);
    assert.equal(keyA.length > 0, true);
    assert.equal(checkoutInputs[1]!.confirmedCommercialReview.amount, "350.000000");
  });

  it("keeps validation error when revalidation fails after price change conflict", async () => {
    failCheckoutWithPriceChange = true;
    failRevalidationAfterPriceChange = true;
    const view = renderRegistration();
    const user = await walkToReview(view);
    await user.click(view.getByRole("button", { name: /ir al checkout/i }));
    await waitFor(() => view.getByRole("button", { name: /simular compra aprobada/i }));
    const priorValidationCalls = validationCalls;
    await user.click(view.getByRole("button", { name: /simular compra aprobada/i }));
    await waitFor(() => view.getByText(/ya no está disponible/i));
    assert.equal(checkoutCalls, 1);
    assert.ok(validationCalls > priorValidationCalls);
    assert.equal(view.queryByText(/checkout completado/i), null);
  });
});