import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { AppError } from "../errors/app-error";
import {
  billingFinancialBankTransferConfig,
  resetBillingFinancialBankTransferConfigForTests,
} from "./billing-financial-bank-transfer";
import { setupUnitTestEnv } from "../test-helpers/unit-test-env";

describe("billingFinancialBankTransferConfig", () => {
  afterEach(() => {
    resetBillingFinancialBankTransferConfigForTests();
    setupUnitTestEnv();
  });

  it("resolves bank instructions for configured currency", () => {
    setupUnitTestEnv();
    resetBillingFinancialBankTransferConfigForTests();
    const account = billingFinancialBankTransferConfig.getBankInstructionsForCurrency("USD");
    assert.equal(account.currency, "USD");
  });

  it("rejects missing currency account", () => {
    setupUnitTestEnv();
    resetBillingFinancialBankTransferConfigForTests();
    assert.throws(
      () => billingFinancialBankTransferConfig.getBankInstructionsForCurrency("EUR"),
      (error: unknown) =>
        error instanceof AppError && error.code === "PUBLIC_CHECKOUT_BANK_ACCOUNT_CURRENCY_MISSING",
    );
  });

  it("rejects duplicate currency accounts in configuration", () => {
    process.env.BILLING_FINANCIAL_BANK_ACCOUNTS_JSON = JSON.stringify([
      {
        currency: "USD",
        holderName: "A",
        bankName: "B",
        accountType: "CBU",
        accountNumber: "1",
      },
      {
        currency: "USD",
        holderName: "C",
        bankName: "D",
        accountType: "CBU",
        accountNumber: "2",
      },
    ]);
    resetBillingFinancialBankTransferConfigForTests();
    assert.throws(
      () => billingFinancialBankTransferConfig.listBankInstructions(),
      (error: unknown) =>
        error instanceof AppError && error.code === "BILLING_FINANCIAL_BANK_CONFIG_INVALID",
    );
    setupUnitTestEnv();
    resetBillingFinancialBankTransferConfigForTests();
  });

  it("reports not ready without configured accounts", () => {
    process.env.BILLING_FINANCIAL_BANK_ACCOUNTS_JSON = "[]";
    resetBillingFinancialBankTransferConfigForTests();
    assert.equal(billingFinancialBankTransferConfig.isBankAccountsConfigured(), false);
    assert.throws(
      () => billingFinancialBankTransferConfig.assertBankTransferReady(),
      (error: unknown) =>
        error instanceof AppError && error.code === "PUBLIC_CHECKOUT_BANK_TRANSFER_UNAVAILABLE",
    );
    setupUnitTestEnv();
    resetBillingFinancialBankTransferConfigForTests();
  });
});