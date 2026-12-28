/**
 * Bank-transfer price filtering on /registro (capabilities-gated, no USD flash).
 */
import { setupDomEnvironment } from "../../test/setup-dom";

setupDomEnvironment();

import { installLayoutPolyfills } from "../../test/layout-polyfills";

installLayoutPolyfills();

import assert from "node:assert/strict";
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, before, describe, it } from "node:test";
import React from "react";
import path from "node:path";
import { mock } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mockApiModule } from "../../test/mock-api-module";

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const PLAN_ID = "11111111-1111-1111-1111-111111111111";
const TIER_ID = "22222222-2222-2222-2222-222222222222";
const PRICE_USD = "33333333-3333-3333-3333-333333333333";
const PRICE_ARS = "44444444-4444-4444-4444-444444444444";

const catalogPayload = {
  asOf: "2026-06-01T12:00:00.000Z",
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
              priceId: PRICE_USD,
              amount: "300.000000",
              currency: "USD",
              billingPeriod: "MONTHLY" as const,
              priceKind: "REGULAR" as const,
              promotional: false,
              effectiveTo: null,
            },
            {
              priceId: PRICE_ARS,
              amount: "500000.000000",
              currency: "ARS",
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

let checkoutCapabilitiesResponse = {
  enabled: true,
  checkoutEnabled: true,
  simulationEnabled: false,
  bankTransferEnabled: true,
  paymentModality: "BANK_TRANSFER" as const,
  bankInstructions: [
    {
      currency: "ARS",
      holderName: "Titular",
      bankName: "Banco",
      accountType: "CBU",
      accountNumber: "123",
      alias: null,
      additionalInstructions: null,
    },
  ],
  registrationTermsText: "Términos",
  registrationTermsFingerprint: "a".repeat(64),
  initialObligationDueCalendarDays: 7,
};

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

mock.module(
  pathToFileURL(path.join(srcRoot, "hooks/usePublicRegistrationCheckoutCapabilities.ts")).href,
  {
    namedExports: {
      usePublicRegistrationCheckoutCapabilities: () => ({
        isLoading: false,
        isError: false,
        isPending: false,
        isSuccess: true,
        data: checkoutCapabilitiesResponse,
      }),
    },
  },
);

mockApiModule("api/public-commercial.api", {
  getPublicCommercialCatalog: async () => catalogPayload,
  getPublicCheckoutSimulationCapabilities: async () => checkoutCapabilitiesResponse,
  validatePublicCommercialOffer: async () => {
    throw new Error("not used in plan step tests");
  },
  toConfirmedCommercialReview: () => ({}),
  submitPublicCompanyRegistrationCheckout: async () => ({
    message: "ok",
    requestId: "req-1",
    status: "ACTIVATED" as const,
  }),
  resendPublicRegistrationVerification: async () => ({ message: "ok", emailSent: true }),
  completePublicRegistrationAccess: async () => ({
    message: "ok",
    ownerEmailMasked: "ow***@demo.test",
    registrationRequestId: "req-1",
    pendingSteps: [],
    emailResent: false,
  }),
}, publicCommercialExports);

let renderPage: typeof import("../../test/render-page").renderPage;
let clearActiveTestQueryClients: typeof import("../../test/render-page").clearActiveTestQueryClients;
let CompanyRegistrationPage: React.ComponentType;

before(async () => {
  ({ renderPage, clearActiveTestQueryClients } = await import("../../test/render-page"));
  ({ CompanyRegistrationPage } = await import("./CompanyRegistrationPage"));
});

afterEach(() => {
  cleanup();
  clearActiveTestQueryClients();
  checkoutCapabilitiesResponse = {
    enabled: true,
    checkoutEnabled: true,
    simulationEnabled: false,
    bankTransferEnabled: true,
    paymentModality: "BANK_TRANSFER",
    bankInstructions: [
      {
        currency: "ARS",
        holderName: "Titular",
        bankName: "Banco",
        accountType: "CBU",
        accountNumber: "123",
        alias: null,
        additionalInstructions: null,
      },
    ],
    registrationTermsText: "Términos",
    registrationTermsFingerprint: "a".repeat(64),
    initialObligationDueCalendarDays: 7,
  };
});

describe("CompanyRegistrationPage bank-transfer price visibility", () => {
  it("does not render USD before filtering and sanitizes URL priceId to ARS", async () => {
    const view = renderPage(<CompanyRegistrationPage />, {
      route: `/registro?planId=${PLAN_ID}&tierId=${TIER_ID}&priceId=${PRICE_USD}`,
      initialEntries: [`/registro?planId=${PLAN_ID}&tierId=${TIER_ID}&priceId=${PRICE_USD}`],
      auth: {
        isAuthenticated: false,
        isLoading: false,
        user: null,
        token: null,
      },
    });

    await waitFor(() => view.getByText(/500\.?000/i));
    const text = view.container.textContent ?? "";
    assert.doesNotMatch(text, /\bUSD\b/);
    assert.doesNotMatch(text, /300\.?000/);
  });

  it("shows both USD and ARS in simulation mode", async () => {
    checkoutCapabilitiesResponse = {
      ...checkoutCapabilitiesResponse,
      simulationEnabled: true,
      bankTransferEnabled: false,
      paymentModality: "SIMULATION",
      bankInstructions: null,
    };
    const view = renderPage(<CompanyRegistrationPage />, {
      route: `/registro?planId=${PLAN_ID}&tierId=${TIER_ID}&priceId=${PRICE_USD}`,
      initialEntries: [`/registro?planId=${PLAN_ID}&tierId=${TIER_ID}&priceId=${PRICE_USD}`],
      auth: {
        isAuthenticated: false,
        isLoading: false,
        user: null,
        token: null,
      },
    });
    await waitFor(() => {
      assert.equal(view.getAllByRole("radio").length, 2);
    });
    const text = view.container.textContent ?? "";
    assert.match(text, /300/);
    assert.match(text, /500\.?000/);
  });
});