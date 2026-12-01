# Checkout validation (CR-05)

## Fixes

- `resolveCheckoutOfferRefresh`: when `PUBLIC_OFFER_PRICE_CHANGED` triggers re-validation and validation **fails**, checkout error no longer overwrites the specific validation message.
- User must reach **review** step with refreshed offer before another checkout attempt (no automatic resubmit).

## Tests

- `public-registration-checkout-flow.test.ts` (3)
- `public-registration-conflict.test.ts` (3)
- Backend `public-company-registration-checkout.service.test.ts` (existing, in unit suite)