import type { BillingFinancialBankInstructions } from "../../types/public-commercial";
import type {
  PublicCommercialPlanOffering,
  PublicCommercialPriceOption,
} from "../../types/public-commercial";

export type RegistrationCatalogSelection = {
  planId: string;
  tierId: string;
  priceId: string;
};

export type VisibleRegistrationPrice = RegistrationCatalogSelection & {
  option: PublicCommercialPriceOption;
};

const configuredBankCurrencies = (
  bankInstructions: BillingFinancialBankInstructions[] | null | undefined,
): Set<string> => new Set((bankInstructions ?? []).map((row) => row.currency.toUpperCase()));

export function filterPriceOptionsForBankTransfer(
  priceOptions: PublicCommercialPriceOption[],
  bankInstructions: BillingFinancialBankInstructions[] | null | undefined,
): PublicCommercialPriceOption[] {
  const allowed = configuredBankCurrencies(bankInstructions);
  if (allowed.size === 0) {
    return [];
  }
  return priceOptions.filter((option) => allowed.has(option.currency.toUpperCase()));
}

export function listVisibleStandardRegistrationPrices(
  plans: PublicCommercialPlanOffering[],
  bankTransferMode: boolean,
  bankInstructions: BillingFinancialBankInstructions[] | null | undefined,
): VisibleRegistrationPrice[] {
  const visible: VisibleRegistrationPrice[] = [];
  for (const plan of plans) {
    if (plan.planKind !== "STANDARD") {
      continue;
    }
    for (const tier of plan.tiers) {
      const priceOptions = bankTransferMode
        ? filterPriceOptionsForBankTransfer(tier.priceOptions, bankInstructions)
        : tier.priceOptions;
      for (const option of priceOptions) {
        visible.push({
          planId: plan.planId,
          tierId: tier.tierId,
          priceId: option.priceId,
          option,
        });
      }
    }
  }
  return visible;
}

export function isRegistrationCatalogSelectionVisible(
  plans: PublicCommercialPlanOffering[],
  selection: RegistrationCatalogSelection,
  bankTransferMode: boolean,
  bankInstructions: BillingFinancialBankInstructions[] | null | undefined,
): boolean {
  return listVisibleStandardRegistrationPrices(plans, bankTransferMode, bankInstructions).some(
    (row) =>
      row.planId === selection.planId &&
      row.tierId === selection.tierId &&
      row.priceId === selection.priceId,
  );
}

/**
 * When bank-transfer checkout is active, keep only price options backed by configured bank accounts.
 * Sanitize invalid query-param selections and auto-pick the sole remaining option when applicable.
 */
export function resolveSanitizedRegistrationCatalogSelection(
  plans: PublicCommercialPlanOffering[],
  current: RegistrationCatalogSelection,
  bankTransferMode: boolean,
  bankInstructions: BillingFinancialBankInstructions[] | null | undefined,
): RegistrationCatalogSelection | null {
  const visible = listVisibleStandardRegistrationPrices(plans, bankTransferMode, bankInstructions);
  if (visible.length === 0) {
    return null;
  }

  const matchesCurrent = visible.find(
    (row) =>
      row.planId === current.planId &&
      row.tierId === current.tierId &&
      row.priceId === current.priceId,
  );
  if (matchesCurrent) {
    return {
      planId: matchesCurrent.planId,
      tierId: matchesCurrent.tierId,
      priceId: matchesCurrent.priceId,
    };
  }

  const sameTier = visible.filter(
    (row) => row.planId === current.planId && row.tierId === current.tierId,
  );
  if (sameTier.length === 1) {
    const only = sameTier[0];
    return { planId: only.planId, tierId: only.tierId, priceId: only.priceId };
  }
  if (sameTier.length > 1 && current.priceId) {
    return null;
  }

  if (visible.length === 1) {
    const only = visible[0];
    return { planId: only.planId, tierId: only.tierId, priceId: only.priceId };
  }

  return null;
}