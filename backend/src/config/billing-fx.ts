import { AppError } from "../errors/app-error";
import { BILLING_FX_SIMULATED_TEST_SOURCE } from "../constants/billing-fx";
import { env } from "./env";

const parsePositiveInt = (value: number, fallback: number): number =>
  Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;

export const billingFxConfig = {
  getQuoteMaxAgeCalendarDays(): number {
    return parsePositiveInt(env.BILLING_FX_QUOTE_MAX_AGE_CALENDAR_DAYS, 30);
  },

  getMinimumRate(): string {
    return env.BILLING_FX_MIN_RATE?.trim() || "0.00000001";
  },

  getMaximumRate(): string {
    return env.BILLING_FX_MAX_RATE?.trim() || "99999999.99999999";
  },

  listConfiguredAdminSources(): string[] {
    const allowedRaw = env.BILLING_FX_ALLOWED_ADMIN_SOURCES?.trim() || "ADMIN_REGISTERED";
    return [
      ...new Set(
        allowedRaw
          .split(",")
          .map((entry) => entry.trim().toUpperCase())
          .filter(Boolean),
      ),
    ];
  },

  /** Sources eligible for real obligation settlement (never simulated test fixtures). */
  listAuthorizedSettlementSources(): string[] {
    return this.listConfiguredAdminSources().filter(
      (source) => source !== BILLING_FX_SIMULATED_TEST_SOURCE,
    );
  },

  assertAdminSourceAllowed(source: string): void {
    const normalized = source.trim().toUpperCase();
    const allowed = new Set(this.listConfiguredAdminSources());
    if (!allowed.has(normalized)) {
      throw new AppError(
        400,
        "BILLING_FX_SOURCE_NOT_ALLOWED",
        "La fuente de cotización no está autorizada.",
      );
    }
  },
};

export const resetBillingFxConfigForTests = (): void => {
  // env is static; tests mutate process.env before importing modules or call config helpers after env patch.
};