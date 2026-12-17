import assert from "node:assert/strict";
import { test } from "node:test";
import { isStorefrontVerification, paidCheckoutReceipts, portraitStyleActivity } from "../lib/services/portrait-funnel-metrics";

test("counts a delayed payment once and excludes unpaid and test receipts", () => {
  const receipt = {
    eventType: "checkout.session.completed",
    stripeSessionId: "s1",
    paymentIntentId: "p1",
    summary: { paymentStatus: "paid", livemode: true },
    amount: 1999,
  };
  assert.deepEqual(paidCheckoutReceipts([
    { ...receipt, summary: { ...receipt.summary, paymentStatus: "unpaid" } },
    receipt,
    { ...receipt, eventType: "checkout.session.async_payment_succeeded" },
    { ...receipt, stripeSessionId: "s2", summary: { ...receipt.summary, livemode: false } },
  ]), [receipt]);
});

test("counts style activity by stable portrait and order IDs", () => {
  const activity = {
    portraitId: "p1",
    orderId: "o1",
    metadata: { stylePackSlug: "fine-art", styleVariantSlug: "watercolor" },
  };
  const preview = { ...activity, eventName: "preview_created" };
  const checkout = { ...activity, eventName: "checkout_started" };
  const purchase = { ...activity, eventName: "purchase_completed" };
  assert.deepEqual(portraitStyleActivity([
    preview, preview, checkout, checkout, purchase, purchase, { ...purchase, metadata: {} },
  ]), [{ style: "fine art / watercolor", galleryClicks: 0, previews: 1, checkouts: 1, payments: 1 }]);
});

test("attributes storefront discovery to its style and ignores preview CTA clicks in that column", () => {
  const click = {
    eventName: "landing_cta_clicked",
    portraitId: null,
    orderId: null,
    metadata: { pack: "fine-art", variant: "watercolor", location: "pet-showcase" },
  };
  assert.deepEqual(portraitStyleActivity([
    click,
    { ...click, metadata: { ...click.metadata, location: "style_details" } },
    { ...click, metadata: { ...click.metadata, location: "hero" } },
  ]), [{ style: "fine art / watercolor", galleryClicks: 2, previews: 0, checkouts: 0, payments: 0 }]);
});

test("excludes only labeled storefront QA campaign events", () => {
  assert.equal(isStorefrontVerification({ utmSource: "qa", utmCampaign: "storefront-verification-77" }), true);
  assert.equal(isStorefrontVerification({ utmSource: "qa", utmCampaign: "customer" }), false);
  assert.equal(isStorefrontVerification({ utmSource: null, utmCampaign: null }), false);
  assert.equal(isStorefrontVerification({ utmSource: "newsletter", utmCampaign: "storefront-verification-77" }), false);
});
