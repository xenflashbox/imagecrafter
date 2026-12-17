import assert from "node:assert/strict";
import { test } from "node:test";
import { customerOrderStatus, customerTrackingUrl } from "../lib/services/customer-order-status";

test("distinguishes order and fulfillment milestones without treating shipped prints as unpaid", () => {
  const print = (status: string, fulfillmentStatus: string | null = null) =>
    customerOrderStatus({ type: "print", status, fulfillmentStatus });
  assert.equal(print("pending").paid, false);
  assert.match(print("failed").title, /wasn’t completed/);
  assert.equal(print("shipped").paid, true);
  assert.equal(print("delivered").title, "Print delivered");
  assert.equal(print("refunded", "gelato:shipped").title, "Order refunded");
  assert.equal(print("paid", "submission_needs_reconciliation").needsHelp, true);
  assert.equal(print("fulfilled", "Cancelled").title, "Print fulfillment needs attention");
  assert.equal(print("fulfilled", "gelato:printed").title, "Print in production");
  assert.equal(print("paid").title, "Payment confirmed");
  assert.equal(print("paid", "submission_blocked_test_payment").title, "Test payment confirmed");
  assert.equal(customerOrderStatus({ type: "digital", status: "shipped", fulfillmentStatus: null }).paid, false);
});

test("allows only absolute web tracking links without embedded credentials", () => {
  assert.equal(customerTrackingUrl("https://tracking.example/order"), "https://tracking.example/order");
  for (const value of ["javascript:alert(1)", "/track/123", "https://user:password@example.com", "https://"]) {
    assert.equal(customerTrackingUrl(value), null);
  }
});
