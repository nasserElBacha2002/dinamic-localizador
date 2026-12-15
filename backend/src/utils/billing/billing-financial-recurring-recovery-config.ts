import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { startOfUtcDay } from "./billing-financial-obligation-period";

export const resolveRecurringRecoveryAuthorizedFrom = (): Date | undefined => {
  const raw = env.BILLING_FINANCIAL_RECURRING_OBLIGATION_RECOVERY_AUTHORIZED_FROM?.trim();
  if (!raw) {
    return undefined;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(
      500,
      "BILLING_FINANCIAL_RECURRING_RECOVERY_CONFIG_INVALID",
      "Configuración de recuperación recurrente inválida.",
    );
  }
  return startOfUtcDay(parsed);
};