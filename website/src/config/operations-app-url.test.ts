import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  buildOperationsRegistrationUrl,
  buildOperationsTrialRegistrationUrl,
  getOperationsAppUrl,
  getOperationsLoginUrl,
  OPERATIONS_APP_PUBLIC_ORIGIN,
} from "./operations-app-url";

const TRIAL_PATH = "/registro/prueba-gratis";

describe("operations-app-url", () => {
  const previousProcessUrl = process.env.VITE_OPERATIONS_APP_URL;

  afterEach(() => {
    delete (globalThis as { __VITE_OPERATIONS_APP_URL__?: string }).__VITE_OPERATIONS_APP_URL__;
    if (previousProcessUrl === undefined) {
      delete process.env.VITE_OPERATIONS_APP_URL;
    } else {
      process.env.VITE_OPERATIONS_APP_URL = previousProcessUrl;
    }
  });

  it("usa /login relativo cuando no hay URL de app configurada", () => {
    delete process.env.VITE_OPERATIONS_APP_URL;
    assert.equal(getOperationsAppUrl(), "");
    assert.equal(getOperationsLoginUrl(), "/login");
  });

  it("sin base configurada, /registro apunta a la app y no al apex", () => {
    delete process.env.VITE_OPERATIONS_APP_URL;
    assert.equal(getOperationsAppUrl(), "");
    assert.equal(
      buildOperationsTrialRegistrationUrl(),
      `${OPERATIONS_APP_PUBLIC_ORIGIN}${TRIAL_PATH}`,
    );
    assert.equal(
      buildOperationsRegistrationUrl({ planId: "plan-1", tierId: "tier-1", priceId: "price-1" }),
      `${OPERATIONS_APP_PUBLIC_ORIGIN}/registro?planId=plan-1&tierId=tier-1&priceId=price-1`,
    );
    assert.equal(buildOperationsRegistrationUrl(), `${OPERATIONS_APP_PUBLIC_ORIGIN}/registro`);
  });

  it("respeta VITE_OPERATIONS_APP_URL en los CTA de registro", () => {
    delete process.env.VITE_OPERATIONS_APP_URL;
    (globalThis as { __VITE_OPERATIONS_APP_URL__?: string }).__VITE_OPERATIONS_APP_URL__ =
      "http://localhost:8084/";
    assert.equal(buildOperationsTrialRegistrationUrl(), `http://localhost:8084${TRIAL_PATH}`);
    assert.equal(
      buildOperationsRegistrationUrl({ planId: "plan-1" }),
      "http://localhost:8084/registro?planId=plan-1",
    );
  });

  it("el prerender en Node lee process.env cuando import.meta.env no está definido", () => {
    delete (globalThis as { __VITE_OPERATIONS_APP_URL__?: string }).__VITE_OPERATIONS_APP_URL__;
    process.env.VITE_OPERATIONS_APP_URL = "https://app.example.test/";
    assert.equal(getOperationsAppUrl(), "https://app.example.test");
    assert.equal(buildOperationsTrialRegistrationUrl(), `https://app.example.test${TRIAL_PATH}`);
  });

  it("usa URL absoluta cuando el entorno de test define base", () => {
    (globalThis as { __VITE_OPERATIONS_APP_URL__?: string }).__VITE_OPERATIONS_APP_URL__ =
      "http://localhost:8084";
    assert.equal(getOperationsAppUrl(), "http://localhost:8084");
    assert.equal(getOperationsLoginUrl(), "http://localhost:8084/login");
  });

  it("builds production-style login URL when app subdomain is configured", () => {
    (globalThis as { __VITE_OPERATIONS_APP_URL__?: string }).__VITE_OPERATIONS_APP_URL__ =
      "https://app.dinamicoperations.com";
    assert.equal(getOperationsLoginUrl(), "https://app.dinamicoperations.com/login");
  });
});
