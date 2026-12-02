export const SIMULATED_CHECKOUT_OUTCOMES = ["APPROVED", "REJECTED", "CANCELLED"] as const;
export type SimulatedCheckoutOutcome = (typeof SIMULATED_CHECKOUT_OUTCOMES)[number];

export const isSimulatedCheckoutOutcome = (value: string): value is SimulatedCheckoutOutcome =>
  (SIMULATED_CHECKOUT_OUTCOMES as readonly string[]).includes(value);