export function customerOrderStatus(order: { type: string; status: string; fulfillmentStatus: string | null }) {
  const print = order.type === "print";
  const paid = ["paid", "fulfilled"].includes(order.status) ||
    (print && ["shipped", "delivered"].includes(order.status));

  if (order.status === "refunded") {
    return { paid, title: "Order refunded", detail: "This order has been refunded. Contact support if you need help.", needsHelp: true };
  }
  if (order.status === "failed") {
    return { paid, title: "Payment wasn’t completed", detail: "Return to your preview to try checkout again.", needsHelp: false };
  }
  if (!paid) {
    return { paid, title: "Waiting for payment confirmation", detail: "If you just paid, check this page again in a moment.", needsHelp: false };
  }
  if (!print) return { paid, title: "Payment confirmed", detail: "Your digital portrait purchase is confirmed.", needsHelp: false };

  if (order.status === "delivered") {
    return { paid, title: "Print delivered", detail: "The carrier has marked your print as delivered.", needsHelp: false };
  }
  if (order.status === "shipped") {
    return { paid, title: "Print shipped", detail: "Your print is on its way. Tracking appears below when available.", needsHelp: false };
  }

  const stage = order.fulfillmentStatus?.replace(/^gelato:/, "").toLowerCase();
  if (stage === "submission_blocked_test_payment") {
    return { paid, title: "Test payment confirmed", detail: "This test print will not be produced or shipped.", needsHelp: false };
  }
  if (stage && ["canceled", "cancelled", "failed", "error"].includes(stage)) {
    return { paid, title: "Print fulfillment needs attention", detail: "We received your payment, but the print provider reported a problem.", needsHelp: true };
  }
  if (stage && ["submission_failed", "submission_needs_reconciliation", "submission_blocked_missing_data",
    "submission_blocked_pending_upscale", "on_hold", "onhold", "pending_approval"].includes(stage)) {
    return { paid, title: "Print order being reviewed", detail: "We received your payment. Your print order needs a check before it can move forward.", needsHelp: true };
  }
  if (stage && ["inprogress", "in_production", "inproduction", "printed", "passed"].includes(stage)) {
    return { paid, title: "Print in production", detail: "Your print is being prepared. Check here for tracking after it ships.", needsHelp: false };
  }
  return { paid, title: "Payment confirmed", detail: "Your print order is being prepared for fulfillment.", needsHelp: false };
}

export function customerTrackingUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
