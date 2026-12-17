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

const GALLERY_LOCATIONS = new Set(["pet-showcase", "style_name", "style_details"]);

export function isStorefrontVerification(event: { utmSource: string | null; utmCampaign: string | null }) {
  return event.utmSource === "qa" && Boolean(event.utmCampaign?.startsWith("storefront-verification-"));
}

function activityStyle(event: FunnelEvent) {
  const metadata = event.metadata;
  if (!metadata || typeof metadata !== "object") return null;

  if (event.eventName === "landing_cta_clicked") {
    if (!("location" in metadata) || typeof metadata.location !== "string" ||
        !GALLERY_LOCATIONS.has(metadata.location) || !("pack" in metadata) || !("variant" in metadata)) return null;
    return { pack: metadata.pack, variant: metadata.variant };
  }

  if (!["preview_created", "checkout_started", "purchase_completed"].includes(event.eventName) ||
      !("stylePackSlug" in metadata) || !("styleVariantSlug" in metadata)) return null;
  return { pack: metadata.stylePackSlug, variant: metadata.styleVariantSlug };
}

export function portraitStyleActivity(events: FunnelEvent[]) {
  const rows = new Map<string, {
    style: string;
    galleryClicks: number;
    previews: Set<string>;
    checkouts: Set<string>;
    payments: Set<string>;
  }>();

  for (const event of events) {
    const entry = activityStyle(event);
    if (!entry || typeof entry.pack !== "string" || typeof entry.variant !== "string" ||
        !entry.pack || !entry.variant) continue;
    const style = `${entry.pack} / ${entry.variant}`;
    let row = rows.get(style);
    if (!row) {
      row = { style, galleryClicks: 0, previews: new Set(), checkouts: new Set(), payments: new Set() };
      rows.set(style, row);
    }
    if (event.eventName === "landing_cta_clicked") row.galleryClicks++;
    if (event.eventName === "preview_created" && event.portraitId) row.previews.add(event.portraitId);
    if (event.eventName === "checkout_started" && event.orderId) row.checkouts.add(event.orderId);
    if (event.eventName === "purchase_completed" && event.orderId) row.payments.add(event.orderId);
  }

  return [...rows.values()].map((row) => ({
    style: row.style.replace(/-/g, " "),
    galleryClicks: row.galleryClicks,
    previews: row.previews.size,
    checkouts: row.checkouts.size,
    payments: row.payments.size,
  })).sort((a, b) => b.previews - a.previews || b.checkouts - a.checkouts ||
    b.galleryClicks - a.galleryClicks || a.style.localeCompare(b.style));
}
