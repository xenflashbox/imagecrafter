import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";
import { selectPortraitPrices } from "../lib/services/pricing";

function price(id: string, fields: Partial<Stripe.Price> = {}): Stripe.Price {
  return {
    id, product: { id: "product", active: true, metadata: { sku: "DIGITAL" }, name: "Portrait", default_price: "preferred" },
    active: true, currency: "usd", type: "one_time", billing_scheme: "per_unit",
    unit_amount: 1999, transform_quantity: null, ...fields,
  } as Stripe.Price;
}

test("uses the eligible USD one-time default and never reinterprets a foreign or recurring amount", () => {
  const eligible = price("preferred");
  assert.equal(selectPortraitPrices([
    price("recurring", { type: "recurring", unit_amount: 400 }),
    price("euro", { currency: "eur", unit_amount: 700 }),
    price("transformed", { transform_quantity: { divide_by: 10, round: "up" } }),
    price("older"),
    eligible,
  ]).get("DIGITAL")?.priceId, "preferred");
  assert.equal(selectPortraitPrices([price("only-euro", { currency: "eur" })]).size, 0);
});

test("rejects ambiguity within a product or across products sharing a SKU", () => {
  const preferred = price("preferred");
  assert.equal(selectPortraitPrices([price("first"), price("second")]).size, 0);
  const otherProduct = { ...(preferred.product as Stripe.Product), id: "different-product", default_price: "different-price" };
  assert.equal(selectPortraitPrices([preferred, price("different-price", { product: otherProduct })]).size, 0);
  assert.equal(selectPortraitPrices([price("single")]).get("DIGITAL")?.priceId, "single");
});
