import assert from "node:assert/strict";
import { test } from "node:test";
import { printCheckoutEnabled } from "../lib/launch-flags";

test("direct print checkout needs explicit activation and Gelato configuration", () => {
  const keys = [
    "STRIPE_DIRECT_PRINT_CHECKOUT_ENABLED",
    "PRINT_CHECKOUT_ENABLED",
    "GELATO_API_KEY",
    "GELATO_STORE_ID",
  ] as const;
  const original = keys.map((key) => process.env[key]);

  try {
    process.env.GELATO_API_KEY = "test-key";
    process.env.GELATO_STORE_ID = "test-store";
    process.env.PRINT_CHECKOUT_ENABLED = "true";
    delete process.env.STRIPE_DIRECT_PRINT_CHECKOUT_ENABLED;
    assert.equal(printCheckoutEnabled(), false);

    process.env.STRIPE_DIRECT_PRINT_CHECKOUT_ENABLED = "true";
    assert.equal(printCheckoutEnabled(), true);

    process.env.PRINT_CHECKOUT_ENABLED = "false";
    assert.equal(printCheckoutEnabled(), false);

    delete process.env.PRINT_CHECKOUT_ENABLED;
    delete process.env.GELATO_STORE_ID;
    assert.equal(printCheckoutEnabled(), false);
  } finally {
    keys.forEach((key, index) => {
      if (original[index] === undefined) delete process.env[key];
      else process.env[key] = original[index];
    });
  }
});
