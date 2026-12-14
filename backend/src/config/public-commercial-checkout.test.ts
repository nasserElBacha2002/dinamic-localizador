import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { resetBillingFinancialBankTransferConfigForTests } from "./billing-financial-bank-transfer";
import { publicCommercialCheckoutConfig } from "./public-commercial-checkout";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";

describe("publicCommercialCheckoutConfig payment modality", () => {
  afterEach(() => {
    mock.reset();
    setupUnitTestEnv();
    resetBillingFinancialBankTransferConfigForTests();
    mock.method(publicCommercialCheckoutConfig, "isSimulationEnabled", () => true);
    mock.method(publicCommercialCheckoutConfig, "isBankTransferEnabled", () => false);
  });

  it("defaults to DISABLED when simulation and bank transfer are off", () => {
    mock.method(publicCommercialCheckoutConfig, "isSimulationEnabled", () => false);
    mock.method(publicCommercialCheckoutConfig, "isBankTransferEnabled", () => false);
    assert.equal(publicCommercialCheckoutConfig.resolvePaymentModality(), "DISABLED");
    assert.equal(publicCommercialCheckoutConfig.isCheckoutEnabled(), false);
  });

  it("prefers SIMULATION when simulation flag is enabled", () => {
    mock.method(publicCommercialCheckoutConfig, "isSimulationEnabled", () => true);
    assert.equal(publicCommercialCheckoutConfig.resolvePaymentModality(), "SIMULATION");
  });

  it("uses BANK_TRANSFER only when enabled and bank accounts exist", () => {
    mock.method(publicCommercialCheckoutConfig, "isSimulationEnabled", () => false);
    mock.method(publicCommercialCheckoutConfig, "isBankTransferEnabled", () => true);
    setupUnitTestEnv();
    resetBillingFinancialBankTransferConfigForTests();
    assert.equal(publicCommercialCheckoutConfig.resolvePaymentModality(), "BANK_TRANSFER");
  });
});