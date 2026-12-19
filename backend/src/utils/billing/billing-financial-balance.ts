import type {
  BillingFinancialObligationBalance,
  BillingFinancialObligationStatus,
  BillingFinancialTransferMovement,
} from "../../types/billing-financial-transfer-movement";
import type { BillingFinancialObligation } from "../../types/billing-financial-obligation";
import {
  resolveObligationExigibleAmount,
  resolveObligationExigibleCurrency,
} from "./billing-financial-obligation-exigible";
import {
  compareFinancialAggregateScaled,
  formatFinancialAggregateScaled,
  scaledPersistedMovementAmount,
  toScaledFinancialAggregate,
} from "./billing-financial-aggregate-arithmetic";
import {
  assertNetPaidDoesNotExceedObligation,
  assertReversalsDoNotExceedPayments,
  BillingFinancialInconsistencyError,
} from "./billing-financial-inconsistency";
import {
  compareDecimal18_6,
  decimal18_6Equal,
  quantizeToSqlDecimal18_6,
  toScaledPersistedDecimal18_6,
} from "./commercial-benefit-decimal";

const ZERO = "0";
const ZERO_SCALED = 0n;

export type MovementTotals = {
  totalPayments: string;
  totalReversals: string;
  netPaidAmount: string;
};

export { BillingFinancialInconsistencyError };

export const aggregateMovementTotals = (
  movements: BillingFinancialTransferMovement[],
): MovementTotals => {
  let totalPaymentsScaled = ZERO_SCALED;
  let totalReversalsScaled = ZERO_SCALED;
  for (const movement of movements) {
    const amountScaled = scaledPersistedMovementAmount(movement.amount);
    if (movement.movementKind === "PAYMENT") {
      totalPaymentsScaled += amountScaled;
    } else if (movement.movementKind === "REVERSAL") {
      totalReversalsScaled += amountScaled;
    }
  }

  assertReversalsDoNotExceedPayments(
    formatFinancialAggregateScaled(totalPaymentsScaled),
    formatFinancialAggregateScaled(totalReversalsScaled),
  );

  const netPaidScaled = totalPaymentsScaled - totalReversalsScaled;

  return {
    totalPayments: formatFinancialAggregateScaled(totalPaymentsScaled),
    totalReversals: formatFinancialAggregateScaled(totalReversalsScaled),
    netPaidAmount: formatFinancialAggregateScaled(netPaidScaled),
  };
};

export const deriveBillingFinancialObligationStatus = (input: {
  originalAmount: string;
  pendingBalance: string;
  netPaidAmount: string;
  dueAt: Date;
  referenceNow: Date;
}): { status: BillingFinancialObligationStatus; isOverdue: boolean } => {
  const originalScaled = toScaledPersistedDecimal18_6(quantizeToSqlDecimal18_6(input.originalAmount));
  const pendingScaled = toScaledFinancialAggregate(input.pendingBalance);
  const netPaidScaled = toScaledFinancialAggregate(input.netPaidAmount);
  const isPaid =
    compareFinancialAggregateScaled(pendingScaled, ZERO_SCALED) === 0 ||
    compareFinancialAggregateScaled(netPaidScaled, originalScaled) === 0;
  const isOverdue = !isPaid && input.referenceNow.getTime() > input.dueAt.getTime();

  if (isPaid) {
    return { status: "PAID", isOverdue: false };
  }
  if (isOverdue) {
    return { status: "OVERDUE", isOverdue: true };
  }
  if (compareFinancialAggregateScaled(netPaidScaled, ZERO_SCALED) === 0) {
    return { status: "PENDING", isOverdue: false };
  }
  return { status: "PARTIAL", isOverdue: false };
};

export const deriveBillingFinancialObligationBalance = (input: {
  obligation: BillingFinancialObligation;
  movements: BillingFinancialTransferMovement[];
  referenceNow: Date;
}): BillingFinancialObligationBalance => {
  const originalAmount = resolveObligationExigibleAmount(input.obligation);
  const originalScaled = toScaledPersistedDecimal18_6(originalAmount);
  const totals = aggregateMovementTotals(input.movements);
  assertNetPaidDoesNotExceedObligation(totals.netPaidAmount, originalAmount);
  const netPaidScaled = toScaledFinancialAggregate(totals.netPaidAmount);
  const pendingScaled = originalScaled - netPaidScaled;
  const pendingBalance = formatFinancialAggregateScaled(pendingScaled);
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
    currency: resolveObligationExigibleCurrency(input.obligation),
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