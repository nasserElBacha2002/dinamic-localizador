import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "../errors/app-error";
import { env } from "./env";

export type BillingFinancialBankInstructions = {
  currency: string;
  holderName: string;
  bankName: string;
  accountType: string;
  accountNumber: string;
  alias: string | null;
  additionalInstructions: string | null;
};

const bankAccountSchema = z
  .object({
    currency: z.string().trim().length(3).transform((value) => value.toUpperCase()),
    holderName: z.string().trim().min(1).max(200),
    bankName: z.string().trim().min(1).max(200),
    accountType: z.string().trim().min(1).max(40),
    accountNumber: z.string().trim().min(1).max(80),
    alias: z.string().trim().min(1).max(120).optional().nullable(),
    additionalInstructions: z.string().trim().max(2000).optional().nullable(),
  })
  .strict();

const bankAccountsJsonSchema = z.array(bankAccountSchema).min(1);

const readBankAccountsJsonRaw = (): string | undefined => {
  const fromProcess = process.env.BILLING_FINANCIAL_BANK_ACCOUNTS_JSON;
  if (fromProcess !== undefined) {
    return fromProcess.trim() || undefined;
  }
  return env.BILLING_FINANCIAL_BANK_ACCOUNTS_JSON?.trim();
};

const parseConfiguredBankAccounts = (): BillingFinancialBankInstructions[] => {
  const raw = readBankAccountsJsonRaw();
  if (!raw) {
    return [];
  }
  if (raw === "[]") {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new AppError(
      500,
      "BILLING_FINANCIAL_BANK_CONFIG_INVALID",
      "La configuración bancaria no es JSON válido.",
    );
  }
  const validated = bankAccountsJsonSchema.safeParse(parsed);
  if (!validated.success) {
    throw new AppError(
      500,
      "BILLING_FINANCIAL_BANK_CONFIG_INVALID",
      "La configuración bancaria no cumple el formato esperado.",
    );
  }
  const currencies = new Set<string>();
  for (const row of validated.data) {
    if (currencies.has(row.currency)) {
      throw new AppError(
        500,
        "BILLING_FINANCIAL_BANK_CONFIG_INVALID",
        `Hay más de una cuenta configurada para la moneda ${row.currency}.`,
      );
    }
    currencies.add(row.currency);
  }
  return validated.data.map((row) => ({
    currency: row.currency,
    holderName: row.holderName,
    bankName: row.bankName,
    accountType: row.accountType,
    accountNumber: row.accountNumber,
    alias: row.alias ?? null,
    additionalInstructions: row.additionalInstructions ?? null,
  }));
};

let cachedAccounts: BillingFinancialBankInstructions[] | null = null;

const loadBankAccounts = (): BillingFinancialBankInstructions[] => {
  if (cachedAccounts === null) {
    cachedAccounts = parseConfiguredBankAccounts();
  }
  return cachedAccounts;
};

export const resetBillingFinancialBankTransferConfigForTests = (): void => {
  cachedAccounts = null;
};

export const billingFinancialBankTransferConfig = {
  getInitialObligationDueCalendarDays(): number {
    return env.BILLING_FINANCIAL_INITIAL_OBLIGATION_DUE_CALENDAR_DAYS;
  },

  getRegistrationTermsText(): string {
    return (
      env.PUBLIC_COMMERCIAL_REGISTRATION_TERMS_TEXT?.trim() ||
      "Al confirmar aceptás los términos comerciales vigentes y te comprometés a abonar por transferencia bancaria dentro del plazo indicado."
    );
  },

  isBankAccountsConfigured(): boolean {
    return loadBankAccounts().length > 0;
  },

  assertBankTransferReady(): void {
    if (!loadBankAccounts().length) {
      throw new AppError(
        503,
        "PUBLIC_CHECKOUT_BANK_TRANSFER_UNAVAILABLE",
        "El checkout por transferencia bancaria no está configurado.",
      );
    }
  },

  getBankInstructionsForCurrency(currency: string): BillingFinancialBankInstructions {
    const normalized = currency.trim().toUpperCase();
    const account = loadBankAccounts().find((row) => row.currency === normalized);
    if (!account) {
      throw new AppError(
        503,
        "PUBLIC_CHECKOUT_BANK_ACCOUNT_CURRENCY_MISSING",
        `No hay datos bancarios configurados para la moneda ${normalized}.`,
      );
    }
    return account;
  },

  listBankInstructions(): BillingFinancialBankInstructions[] {
    return [...loadBankAccounts()];
  },

  computeConfigurationFingerprint(): string {
    const termsText =
      env.PUBLIC_COMMERCIAL_REGISTRATION_TERMS_TEXT?.trim() ||
      "Al confirmar aceptás los términos comerciales vigentes y te comprometés a abonar por transferencia bancaria dentro del plazo indicado.";
    const payload = JSON.stringify({
      dueDays: env.BILLING_FINANCIAL_INITIAL_OBLIGATION_DUE_CALENDAR_DAYS,
      termsText,
      accounts: loadBankAccounts().map((row) => ({
        currency: row.currency,
        holderName: row.holderName,
        bankName: row.bankName,
        accountType: row.accountType,
        accountNumber: row.accountNumber,
        alias: row.alias,
        additionalInstructions: row.additionalInstructions,
      })),
    });
    return createHash("sha256").update(payload).digest("hex");
  },
};