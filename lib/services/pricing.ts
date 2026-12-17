/**
 * Stripe is the single source of truth for every price we show or charge.
 *
 * Prices are keyed on the `sku` set in each Stripe *product's* metadata, so
 * repricing is a Stripe edit (new price + archive old) and never a code
 * change. Nothing here falls back to a literal amount: a price we cannot
 * read is an error, because a stale hardcoded number is how the site came to
 * advertise $29.95 while Stripe charged something else.
 */

import Stripe from "stripe";
import { requireEnv } from "@/lib/env";

export interface CatalogPrice {
  sku: string;
  priceId: string;
  unitAmount: number; // cents
  name: string;
  credits: number | null; // credit packs only
}

export class PriceUnavailableError extends Error {
  constructor(sku: string) {
    super(`No active Stripe price for SKU "${sku}"`);
    this.name = "PriceUnavailableError";
  }
}

const TTL_MS = 5 * 60 * 1000;
let cache: { at: number; catalog: Map<string, CatalogPrice> } | null = null;
let inflight: Promise<Map<string, CatalogPrice>> | null = null;

export function selectPortraitPrices(prices: Iterable<Stripe.Price>): Map<string, CatalogPrice> {
  const bySku = new Map<string, Array<{ productId: string; isDefault: boolean; price: CatalogPrice }>>();

  for (const price of prices) {
    const product = price.product;
    if (typeof product === "string" || product.deleted || !product.active ||
        !price.active || price.currency !== "usd" || price.type !== "one_time" ||
        price.billing_scheme !== "per_unit" || price.transform_quantity ||
        price.unit_amount == null || !Number.isInteger(price.unit_amount) || price.unit_amount <= 0) continue;
    const sku = product.metadata?.sku;
    if (!sku) continue;
    const defaultPriceId = typeof product.default_price === "string" ? product.default_price : product.default_price?.id;
    const credits = Number(product.metadata?.credits);
    const candidates = bySku.get(sku) ?? [];
    candidates.push({
      productId: product.id,
      isDefault: defaultPriceId === price.id,
      price: {
        sku, priceId: price.id, unitAmount: price.unit_amount, name: product.name,
        credits: Number.isInteger(credits) && credits > 0 && credits <= 2147483647 ? credits : null,
      },
    });
    bySku.set(sku, candidates);
  }

  const catalog = new Map<string, CatalogPrice>();
  for (const [sku, candidates] of bySku) {
    const first = candidates[0];
    if (candidates.some((candidate) => candidate.productId !== first.productId)) continue;
    const preferred = candidates.find((candidate) => candidate.isDefault);
    if (preferred) catalog.set(sku, preferred.price);
    else if (candidates.length === 1) catalog.set(sku, first.price);
  }
  return catalog;
}

async function fetchCatalog(): Promise<Map<string, CatalogPrice>> {
  const stripe = new Stripe(requireEnv("STRIPE_SECRET_KEY"));
  const prices: Stripe.Price[] = [];
  for await (const price of stripe.prices.list({
    active: true,
    currency: "usd",
    type: "one_time",
    limit: 100,
    expand: ["data.product"],
  })) prices.push(price);

  const catalog = selectPortraitPrices(prices);
  if (catalog.size === 0) throw new Error("Stripe returned no active USD portrait prices");
  return catalog;
}

export async function getPriceCatalog(): Promise<Map<string, CatalogPrice>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.catalog;
  if (!inflight) {
    inflight = fetchCatalog()
      .then((catalog) => {
        cache = { at: Date.now(), catalog };
        return catalog;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export async function getPrice(sku: string): Promise<CatalogPrice> {
  const price = (await getPriceCatalog()).get(sku);
  if (!price) throw new PriceUnavailableError(sku);
  return price;
}

export async function getPrices(skus: string[]): Promise<CatalogPrice[]> {
  const catalog = await getPriceCatalog();
  return skus.map((sku) => {
    const price = catalog.get(sku);
    if (!price) throw new PriceUnavailableError(sku);
    return price;
  });
}

export function formatUsd(cents: number): string {
  return cents % 100 === 0
    ? `$${cents / 100}`
    : `$${(cents / 100).toFixed(2)}`;
}

export const DIGITAL_SKU = "DIGITAL";

/** Credit packs, cheapest first. Credit counts come from Stripe too. */
export const PACK_SKUS = ["PACK-5", "PACK-10", "PACK-60"];

export interface PackPrice extends CatalogPrice {
  credits: number;
}

function assertPack(price: CatalogPrice): PackPrice {
  if (price.credits == null) {
    throw new Error(`Stripe product for ${price.sku} has no credits metadata`);
  }
  return price as PackPrice;
}

export async function getPackCatalog(): Promise<PackPrice[]> {
  return (await getPrices(PACK_SKUS)).map(assertPack);
}

export async function resolvePackPrice(sku: string): Promise<PackPrice | null> {
  if (!PACK_SKUS.includes(sku)) return null;
  const price = (await getPriceCatalog()).get(sku);
  return price ? assertPack(price) : null;
}
