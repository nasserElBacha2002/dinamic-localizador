import sql from "mssql";
import { AppError } from "../../errors/app-error";
import { getPool } from "../../database/connection";
import { billingFxConfig } from "../../config/billing-fx";
import { BILLING_FX_ADMIN_SOURCE } from "../../constants/billing-fx";
import { billingFxQuoteRepository } from "../../repositories/billing/billing-fx-quote.repository";
import { userRepository } from "../../repositories/identity/user.repository";
import type {
  BillingFxQuote,
  RegisterBillingFxQuoteInput,
  ResolveBillingFxQuoteInput,
} from "../../types/billing-fx-quote";
import { quantizeFxRate, toScaledFxRate } from "../../utils/billing/billing-fx-decimal";
import { parseContractInstant } from "../../utils/billing/billing-financial-obligation-period";

const assertUuid = (value: string | null | undefined, field: string): string | null => {
  if (value == null) {
    return null;
  }
  const trimmed = value.trim();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)
  ) {
    throw new AppError(400, "BILLING_FX_INVALID_ID", `${field} inválido.`);
  }
  return trimmed.toLowerCase();
};

const normalizeCurrency = (value: string): string => {
  const normalized = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new AppError(400, "BILLING_FX_INVALID_CURRENCY", "Moneda inválida.");
  }
  return normalized;
};

const assertRateValid = (rate: string): string => {
  const quantized = quantizeFxRate(rate);
  const scaled = toScaledFxRate(quantized);
  if (scaled <= 0n) {
    throw new AppError(400, "BILLING_FX_INVALID_RATE", "La cotización debe ser mayor a cero.");
  }
  const min = toScaledFxRate(billingFxConfig.getMinimumRate());
  const max = toScaledFxRate(billingFxConfig.getMaximumRate());
  if (scaled < min || scaled > max) {
    throw new AppError(400, "BILLING_FX_RATE_OUT_OF_RANGE", "La cotización está fuera de rango permitido.");
  }
  return quantized;
};

export const billingFxQuoteService = {
  async registerAdminQuote(input: RegisterBillingFxQuoteInput): Promise<BillingFxQuote> {
    const fromCurrency = normalizeCurrency(input.fromCurrency);
    const toCurrency = normalizeCurrency(input.toCurrency);
    if (fromCurrency === toCurrency) {
      throw new AppError(
        400,
        "BILLING_FX_SAME_CURRENCY",
        "La cotización requiere monedas de origen y destino distintas.",
      );
    }
    const source = (input.source?.trim() || BILLING_FX_ADMIN_SOURCE).toUpperCase();
    billingFxConfig.assertAdminSourceAllowed(source);
    const rate = assertRateValid(input.rate);
    const effectiveAt = parseContractInstant(input.effectiveAt);
    const createdByUserId = assertUuid(input.createdByUserId, "createdByUserId");
    if (createdByUserId) {
      const actor = await userRepository.findById(createdByUserId);
      if (!actor) {
        throw new AppError(404, "BILLING_FX_ACTOR_NOT_FOUND", "Usuario responsable no encontrado.");
      }
    }
    const adjustmentReason = input.adjustmentReason?.trim() || null;
    if (adjustmentReason && adjustmentReason.length > 500) {
      throw new AppError(400, "BILLING_FX_INVALID_REASON", "El motivo del ajuste es demasiado largo.");
    }

    const ownsTransaction = !input.enlistedTransaction;
    const pool = getPool();
    const transaction = input.enlistedTransaction ?? new sql.Transaction(pool);
    if (ownsTransaction) {
      await transaction.begin();
    }

    try {
      const inserted = await billingFxQuoteRepository.insertInTransaction(transaction, {
        fromCurrency,
        toCurrency,
        rate,
        source,
        effectiveAt,
        createdByUserId,
        adjustmentReason,
      });
      if (ownsTransaction) {
        await transaction.commit();
      }
      return inserted;
    } catch (error) {
      if (ownsTransaction) {
        try {
          await transaction.rollback();
        } catch {
          // ignore
        }
      }
      throw error;
    }
  },

  async resolveEffectiveQuote(input: ResolveBillingFxQuoteInput): Promise<BillingFxQuote> {
    const fromCurrency = normalizeCurrency(input.fromCurrency);
    const toCurrency = normalizeCurrency(input.toCurrency);
    const referenceAt = parseContractInstant(input.referenceAt);
    const msPerDay = 24 * 60 * 60 * 1000;
    const notOlderThan = new Date(
      referenceAt.getTime() - billingFxConfig.getQuoteMaxAgeCalendarDays() * msPerDay,
    );

    const findOrThrow = async (transaction: sql.Transaction): Promise<BillingFxQuote> => {
      const allowedSources = billingFxConfig.listAuthorizedSettlementSources();
      const quote = await billingFxQuoteRepository.findEffectiveInTransaction(transaction, {
        fromCurrency,
        toCurrency,
        referenceAt,
        notOlderThan,
        allowedSources,
      });
      if (!quote) {
        throw new AppError(
          409,
          "BILLING_FX_QUOTE_NOT_FOUND",
          "No hay una cotización válida para la fecha indicada.",
        );
      }
      return quote;
    };

    if (input.enlistedTransaction) {
      return findOrThrow(input.enlistedTransaction);
    }

    const pool = getPool();
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const quote = await findOrThrow(transaction);
      await transaction.commit();
      return quote;
    } catch (error) {
      try {
        await transaction.rollback();
      } catch {
        // ignore
      }
      throw error;
    }
  },

  async getQuoteById(id: string): Promise<BillingFxQuote> {
    const normalized = assertUuid(id, "id");
    if (!normalized) {
      throw new AppError(400, "BILLING_FX_INVALID_ID", "id inválido.");
    }
    const quote = await billingFxQuoteRepository.findById(normalized);
    if (!quote) {
      throw new AppError(404, "BILLING_FX_QUOTE_NOT_FOUND", "Cotización no encontrada.");
    }
    return quote;
  },
};