export const PUBLIC_REGISTRATION_CHECKOUT_CHANNELS = [
  "CHECKOUT_SIMULATION",
  "BANK_TRANSFER",
] as const;

export type PublicRegistrationCheckoutChannel = (typeof PUBLIC_REGISTRATION_CHECKOUT_CHANNELS)[number];