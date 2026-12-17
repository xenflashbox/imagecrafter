type StripeReceipt = {
  eventType: string;
  stripeSessionId: string | null;
  paymentIntentId: string | null;
  summary: unknown;
};

export function paidCheckoutReceipts<T extends StripeReceipt>(events: T[]): T[] {
  const paid = new Map<string, T>();
  for (const event of events) {
    if (event.eventType !== "checkout.session.completed" &&
        event.eventType !== "checkout.session.async_payment_succeeded") continue;
    if (!event.summary || typeof event.summary !== "object" ||
        !("paymentStatus" in event.summary) || event.summary.paymentStatus !== "paid") continue;
    if ("livemode" in event.summary && event.summary.livemode === false) continue;
    const key = event.stripeSessionId || event.paymentIntentId;
    if (key && !paid.has(key)) paid.set(key, event);
  }
  return [...paid.values()];
}

type FunnelEvent = {
  eventName: string;
  portraitId: string | null;
  orderId: string | null;
  metadata: unknown;
};

export function portraitStyleActivity(events: FunnelEvent[]) {
  const rows = new Map<string, { style: string; previews: Set<string>; checkouts: Set<string>; payments: Set<string> }>();
  for (const event of events) {
    if (!["preview_created", "checkout_started", "purchase_completed"].includes(event.eventName)) continue;
    if (!event.metadata || typeof event.metadata !== "object" ||
        !("stylePackSlug" in event.metadata) || !("styleVariantSlug" in event.metadata)) continue;
    const { stylePackSlug, styleVariantSlug } = event.metadata;
    if (typeof stylePackSlug !== "string" || typeof styleVariantSlug !== "string" ||
        !stylePackSlug || !styleVariantSlug) continue;
    const style = `${stylePackSlug} / ${styleVariantSlug}`;
    let row = rows.get(style);
    if (!row) {
      row = { style, previews: new Set(), checkouts: new Set(), payments: new Set() };
      rows.set(style, row);
    }
    if (event.eventName === "preview_created" && event.portraitId) row.previews.add(event.portraitId);
    if (event.eventName === "checkout_started" && event.orderId) {
      row.checkouts.add(event.orderId);
    }
    if (event.eventName === "purchase_completed" && event.orderId) row.payments.add(event.orderId);
  }
  return [...rows.values()].map((row) => ({
    style: row.style.replace(/-/g, " "),
    previews: row.previews.size,
    checkouts: row.checkouts.size,
    payments: row.payments.size,
  })).sort((a, b) => b.previews - a.previews || b.checkouts - a.checkouts || a.style.localeCompare(b.style));
}
