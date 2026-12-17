import assert from "node:assert/strict";
import { test } from "node:test";
import { paidCheckoutReceipts, portraitStyleActivity } from "../lib/services/portrait-funnel-metrics";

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
  ]), [{ style: "fine art / watercolor", previews: 1, checkouts: 1, payments: 1 }]);
});
