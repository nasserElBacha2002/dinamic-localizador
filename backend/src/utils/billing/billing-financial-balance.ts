import type {
  BillingFinancialObligationBalance,
  BillingFinancialObligationStatus,
  BillingFinancialTransferMovement,
} from "../../types/billing-financial-transfer-movement";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import {
  addDecimal18_6,
  compareDecimal18_6,
  decimal18_6Equal,
  quantizeToSqlDecimal18_6,
  subtractBenefitAmounts,
} from "./commercial-benefit-decimal";

const ZERO = "0";

export type MovementTotals = {
  totalPayments: string;
  totalReversals: string;
  netPaidAmount: string;
};

export const aggregateMovementTotals = (
  movements: BillingFinancialTransferMovement[],
): MovementTotals => {
  let totalPayments = ZERO;
  let totalReversals = ZERO;
  for (const movement of movements) {
    const amount = quantizeToSqlDecimal18_6(movement.amount);
    if (movement.movementKind === "PAYMENT") {
      totalPayments = addDecimal18_6(totalPayments, amount);
    } else if (movement.movementKind === "REVERSAL") {
      totalReversals = addDecimal18_6(totalReversals, amount);
    }
  }
  const netPaidRaw =
    compareDecimal18_6(totalPayments, totalReversals) >= 0
      ? subtractBenefitAmounts(totalPayments, totalReversals)
      : ZERO;
  return {
    totalPayments: quantizeToSqlDecimal18_6(totalPayments),
    totalReversals: quantizeToSqlDecimal18_6(totalReversals),
    netPaidAmount: quantizeToSqlDecimal18_6(netPaidRaw),
  };
};

export const deriveBillingFinancialObligationStatus = (input: {
  originalAmount: string;
  pendingBalance: string;
  netPaidAmount: string;
  dueAt: Date;
  referenceNow: Date;
}): { status: BillingFinancialObligationStatus; isOverdue: boolean } => {
  const original = quantizeToSqlDecimal18_6(input.originalAmount);
  const pending = quantizeToSqlDecimal18_6(input.pendingBalance);
  const netPaid = quantizeToSqlDecimal18_6(input.netPaidAmount);
  const isPaid = decimal18_6Equal(pending, ZERO);
  const isOverdue = !isPaid && input.referenceNow.getTime() > input.dueAt.getTime();

  if (isPaid) {
    return { status: "PAID", isOverdue: false };
  }
  if (isOverdue) {
    return { status: "OVERDUE", isOverdue: true };
  }
  if (decimal18_6Equal(netPaid, ZERO)) {
    return { status: "PENDING", isOverdue: false };
  }
  return { status: "PARTIAL", isOverdue: false };
};

export const deriveBillingFinancialObligationBalance = (input: {
  obligation: BillingFinancialObligation;
  movements: BillingFinancialTransferMovement[];
  referenceNow: Date;
}): BillingFinancialObligationBalance => {
  const originalAmount = quantizeToSqlDecimal18_6(input.obligation.snapshotAgreedAmount);
  const totals = aggregateMovementTotals(input.movements);
  const pendingBalance =
    compareDecimal18_6(originalAmount, totals.netPaidAmount) >= 0
      ? subtractBenefitAmounts(originalAmount, totals.netPaidAmount)
      : ZERO;
  const dueAt = new Date(input.obligation.dueAt);
  const { status, isOverdue } = deriveBillingFinancialObligationStatus({
    originalAmount,
    pendingBalance,
    netPaidAmount: totals.netPaidAmount,
    dueAt,
    referenceNow: input.referenceNow,
  });

  return {
    obligationId: input.obligation.id,
    currency: input.obligation.snapshotCurrency.trim().toUpperCase(),
    originalAmount,
    totalPayments: totals.totalPayments,
    totalReversals: totals.totalReversals,
    netPaidAmount: totals.netPaidAmount,
    pendingBalance: quantizeToSqlDecimal18_6(pendingBalance),
    dueAt: input.obligation.dueAt,
    isOverdue,
    status,
  };
};

export const assertPaymentDoesNotExceedPendingBalance = (input: {
  paymentAmount: string;
  pendingBalance: string;
}): void => {
  const payment = quantizeToSqlDecimal18_6(input.paymentAmount);
  const pending = quantizeToSqlDecimal18_6(input.pendingBalance);
  if (compareDecimal18_6(payment, ZERO) <= 0) {
    throw new Error("payment amount must be positive");
  }
  if (compareDecimal18_6(payment, pending) > 0) {
    throw new Error("payment exceeds pending balance");
  }
};