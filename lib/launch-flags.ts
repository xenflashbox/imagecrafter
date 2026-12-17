// Stripe Managed Payments does not accept shipping addresses. Enable direct
// print checkout only after the merchant-of-record and tax setup is approved.
export const printCheckoutEnabled = () =>
  process.env.STRIPE_DIRECT_PRINT_CHECKOUT_ENABLED === "true" &&
  process.env.PRINT_CHECKOUT_ENABLED !== "false" &&
  Boolean(process.env.GELATO_API_KEY && process.env.GELATO_STORE_ID);
