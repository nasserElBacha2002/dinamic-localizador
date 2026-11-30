import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolvePublicCommercialCheckoutSimulationEnabled } from "./resolve-public-commercial-checkout-simulation";

describe("resolvePublicCommercialCheckoutSimulationEnabled", () => {
  it("forces disabled in production even when env is true", () => {
    assert.equal(
      resolvePublicCommercialCheckoutSimulationEnabled({
        nodeEnv: "production",
        parsedFlag: true,
        rawEnvValue: "true",
      }),
      false,
    );
  });

  it("defaults to enabled in development when unset", () => {
    assert.equal(
      resolvePublicCommercialCheckoutSimulationEnabled({
        nodeEnv: "development",
        parsedFlag: false,
        rawEnvValue: undefined,
      }),
      true,
    );
  });

  it("respects explicit false in development", () => {
    assert.equal(
      resolvePublicCommercialCheckoutSimulationEnabled({
        nodeEnv: "development",
        parsedFlag: true,
        rawEnvValue: "false",
      }),
      false,
    );
  });

  it("uses parsed flag in test when raw is unset", () => {
    assert.equal(
      resolvePublicCommercialCheckoutSimulationEnabled({
        nodeEnv: "test",
        parsedFlag: false,
        rawEnvValue: undefined,
      }),
      false,
    );
  });
});