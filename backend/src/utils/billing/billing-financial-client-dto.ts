import type {
  BillingFinancialClientMovementView,
  BillingFinancialClientObligationDetail,
  BillingFinancialClientObligationListItem,
  BillingFinancialClientObligationView,
} from "../../types/billing-financial-client";
import type { BillingFinancialAdminObligationListItem } from "../../types/billing-financial-admin";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import type { BillingFinancialTransferMovement } from "../../types/billing-financial-transfer-movement";

export const toClientObligationView = (
  obligation: BillingFinancialObligation,
): BillingFinancialClientObligationView => ({
  id: obligation.id,
  contractPeriodStart: obligation.contractPeriodStart,
  contractPeriodEnd: obligation.contractPeriodEnd,
  snapshotAgreedAmount: obligation.snapshotAgreedAmount,
  snapshotCurrency: obligation.snapshotCurrency,
  dueAt: obligation.dueAt,
});

export const toClientObligationListItem = (
  adminItem: BillingFinancialAdminObligationListItem,
): BillingFinancialClientObligationListItem => ({
  obligation: toClientObligationView(adminItem.obligation),
  originalAmount: adminItem.originalAmount,
  netPaidAmount: adminItem.netPaidAmount,
  pendingBalance: adminItem.pendingBalance,
  currency: adminItem.currency,
  dueAt: adminItem.dueAt,
  status: adminItem.status,
  isOverdue: adminItem.isOverdue,
});

export const toClientMovements = (
  movements: BillingFinancialTransferMovement[],
): BillingFinancialClientMovementView[] => {
  const reversalByPayment = new Map<string, BillingFinancialTransferMovement>();
  for (const movement of movements) {
    if (movement.movementKind === "REVERSAL" && movement.reversedMovementId) {
      reversalByPayment.set(movement.reversedMovementId.toUpperCase(), movement);
    }
  }

  return movements
    .filter((movement) => movement.movementKind === "PAYMENT" || movement.movementKind === "REVERSAL")
    .map((movement) => {
      const isPayment = movement.movementKind === "PAYMENT";
      const reversal = isPayment
        ? reversalByPayment.get(movement.id.toUpperCase())
        : undefined;
      return {
        id: movement.id,
        movementKind: movement.movementKind,
        amount: movement.amount,
        currency: movement.currency,
        effectiveAt: movement.effectiveAt,
        bankTransferReference: movement.bankTransferReference,
        reversalMovementId: reversal?.id ?? null,
        isReversed: isPayment ? reversal != null : false,
      };
    })
    .sort(
      (left, right) => new Date(right.effectiveAt).getTime() - new Date(left.effectiveAt).getTime(),
    );
};

export const toClientObligationDetail = (input: {
  obligation: BillingFinancialObligation;
  balance: BillingFinancialClientObligationDetail["balance"];
  movements: BillingFinancialTransferMovement[];
}): BillingFinancialClientObligationDetail => ({
  obligation: toClientObligationView(input.obligation),
  balance: input.balance,
  movements: toClientMovements(input.movements),
});