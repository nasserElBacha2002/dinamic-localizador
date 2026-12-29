import { setupDomEnvironment } from "../test/setup-dom";

setupDomEnvironment();

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { landingMobileSuppressesVideoDemoCta } from "./landing-mobile-demo-cta";

function catalogQuery(partial: {
  isLoading?: boolean;
  isError?: boolean;
  enabled?: boolean;
  plans?: { planKind: string }[];
}) {
  return {
    isLoading: partial.isLoading ?? false,
    isError: partial.isError ?? false,
    enabled: partial.enabled ?? true,
    data: partial.plans ? { plans: partial.plans } : undefined,
  } as ReturnType<typeof import("../hooks/usePublicCommercialCatalog").usePublicCommercialCatalog>;
}

describe("landingMobileSuppressesVideoDemoCta", () => {
  it("mantiene la banda post-video mientras el catálogo carga", () => {
    assert.equal(landingMobileSuppressesVideoDemoCta(catalogQuery({ isLoading: true })), false);
  });

  it("oculta post-video cuando hay plan CUSTOM", () => {
    assert.equal(
      landingMobileSuppressesVideoDemoCta(catalogQuery({ plans: [{ planKind: "CUSTOM" }] })),
      true,
    );
  });

  it("oculta post-video con catálogo vacío o con error (fallback comercial)", () => {
    assert.equal(landingMobileSuppressesVideoDemoCta(catalogQuery({ isError: true })), true);
    assert.equal(landingMobileSuppressesVideoDemoCta(catalogQuery({ plans: [] })), true);
  });

  it("muestra post-video si hay planes pero ninguno CUSTOM", () => {
    assert.equal(
      landingMobileSuppressesVideoDemoCta(catalogQuery({ plans: [{ planKind: "STANDARD" }] })),
      false,
    );
  });
});