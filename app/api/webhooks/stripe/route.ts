/**
 * POST /api/webhooks/stripe
 * 
 * Handles Stripe webhook events for subscription management
 */

import { after, NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import type { PlanTier, SubscriptionStatus } from "@prisma/client";
import { buildDownloadPageUrl } from "@/lib/services/download-token";
import {
  sendDigitalPurchaseEmail,
  sendPackPurchaseEmail,
  sendPrintPurchaseEmail,
} from "@/lib/services/email-notification";
import { recordPrintSubmissionBlock, submitPaidPrint } from "@/lib/services/submit-paid-print";
import { ensurePortraitUpscaled } from "@/lib/services/portrait-fulfillment";
import { grantPackCredits, getCreditBalance } from "@/lib/services/credits";
import { resolvePackPrice } from "@/lib/services/pricing";
import { trackTikTokEvent } from "@/lib/services/tiktok-events";
import { trackMetaEvent } from "@/lib/services/meta-events";
import { captureBuyer } from "@/lib/services/mautic";
import { requireEnv } from "@/lib/env";
import { expirePortraitOrder } from "@/lib/services/expire-portrait-order";
import { logAnalyticsEvent, logStripeEvent } from "@/lib/services/analytics";

// The print purchase path runs the ×4 hi-res upscale before submitting to the
// print provider (lib/services/portrait-fulfillment.ts), so raise the function
// budget beyond the default to leave headroom for the upscale + retries.
export const maxDuration = 300;

// Built per request, not at module scope: Next.js collects page data during the
// build, so a module-scope client makes every build require a live payment key.
const getStripe = () => new Stripe(requireEnv("STRIPE_SECRET_KEY"));
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!;

/**
 * Run a confirmation send that happens AFTER money has moved.
 *
 * Everything before this point — the credit grant, the paid/purchased status
 * writes, the buyer capture — is the part Stripe may safely retry. A throw from
 * the notification unwinds a fulfilment that already succeeded and puts Stripe
 * into a retry loop that re-runs it, so the send is contained here and reported
 * instead. Same reasoning `captureBuyer` already documents for a Mautic outage.
 */
async function sendPostPaymentEmail(what: string, send: () => Promise<unknown>) {
  try {
    await send();
    return true;
  } catch (error) {
    console.error(
      `[stripe-webhook] ${what} — payment succeeded but confirmation email failed`,
      error instanceof Error ? error.name : "UnknownError"
    );
    return false;
  }
}

// Map Stripe price IDs to plan tiers.
// 2026-07-05 tier collapse (Amendment A3): only FREE/PRO exist. Legacy
// STARTER/TEAM Stripe prices map to PRO so grandfathered subscribers renewing
// on old price IDs keep resolving to a real tier (DB rows were migrated by
// prisma/migrations/20260705_generation_request_dual_engine_tier_collapse.sql).
// Only defined price IDs become keys: interpolating an unset env var yields
// the literal key "undefined", which an undefined priceId lookup would then
// match — granting PRO with no payment behind it.
const PRICE_TO_PLAN: Record<string, PlanTier> = Object.fromEntries(
  [
    process.env.STRIPE_PRICE_PRO,
    process.env.STRIPE_PRICE_STARTER,
    process.env.STRIPE_PRICE_TEAM,
  ]
    .filter((id): id is string => Boolean(id))
    .map((id) => [id, "PRO" as PlanTier])
);

// Plan configurations — sets both credit system and legacy fields
const PLAN_CONFIG: Record<
  PlanTier,
  {
    // Credit system (current)
    creditsLimit: number;
    maxResolution: string;
    hasProjects: boolean;
    hasBatchMode: boolean;
    hasApiAccess: boolean;
    hasWatermark: boolean;
    hasPriorityQueue: boolean;
    // Legacy fields (kept for backwards compat)
    monthlyImageLimit: number;
    canUsePro: boolean;
    canUseBatch: boolean;
    canUse4K: boolean;
    canUseProjects: boolean;
    maxProjectCount: number;
  }
> = {
  FREE: {
    creditsLimit: 10,
    maxResolution: "1K",
    hasProjects: false,
    hasBatchMode: false,
    hasApiAccess: false,
    hasWatermark: true,
    hasPriorityQueue: false,
    monthlyImageLimit: 10,
    canUsePro: false,
    canUseBatch: false,
    canUse4K: false,
    canUseProjects: false,
    maxProjectCount: 0,
  },
  PRO: {
    creditsLimit: 400,
    maxResolution: "4K",
    hasProjects: true,
    // Batch is founder confirmation #1 — off until that decision lands.
    hasBatchMode: false,
    hasApiAccess: false,
    hasWatermark: false,
    hasPriorityQueue: true,
    monthlyImageLimit: 400,
    canUsePro: true,
    canUseBatch: false,
    canUse4K: true,
    canUseProjects: true,
    maxProjectCount: 10,
  },
};

export async function POST(request: NextRequest) {
  const body = await request.text();
  const headersList = await headers();
  const signature = headersList.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = getStripe().webhooks.constructEvent(body, signature, webhookSecret);
  } catch (err) {
    console.error("Webhook signature verification failed:", err);
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    await recordStripeEvent(event);

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, new Date(event.created * 1000));
        break;

      case "customer.subscription.created":
      case "customer.subscription.updated":
        await handleSubscriptionUpdated(event.data.object as Stripe.Subscription);
        break;

      case "customer.subscription.deleted":
        await handleSubscriptionDeleted(event.data.object as Stripe.Subscription);
        break;

      case "invoice.payment_succeeded":
        await handleInvoicePaid(event.data.object as Stripe.Invoice);
        break;

      case "invoice.payment_failed":
        await handleInvoiceFailed(event.data.object as Stripe.Invoice);
        break;

      case "payment_intent.payment_failed":
        await handlePaymentIntentFailed(event.data.object as Stripe.PaymentIntent);
        break;

      case "checkout.session.async_payment_failed":
        await handleCheckoutAsyncPaymentFailed(event.data.object as Stripe.Checkout.Session);
        break;

      case "charge.refunded":
        await handleChargeRefunded(event.data.object as Stripe.Charge);
        break;

      case "checkout.session.expired": {
        const expiredSession = event.data.object as Stripe.Checkout.Session;
        await expirePortraitOrder(prisma.order, expiredSession);
        await logAnalyticsEvent({
          eventName: "checkout_expired",
          orderId: expiredSession.metadata?.orderId || null,
          portraitId: expiredSession.metadata?.portraitId || null,
          stripeSessionId: expiredSession.id,
          metadata: {
            status: expiredSession.status,
            paymentStatus: expiredSession.payment_status,
            amount: expiredSession.amount_total,
            currency: expiredSession.currency,
          },
        });
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Webhook handler error:", error);
    return NextResponse.json({ error: "Webhook handler failed" }, { status: 500 });
  }
}

function paymentIntentIdOf(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && "id" in value && typeof value.id === "string") return value.id;
  return null;
}

async function recordStripeEvent(event: Stripe.Event) {
  const object = event.data.object as unknown as Record<string, unknown>;
  const metadata = (object.metadata || {}) as Record<string, string>;
  const stripeSessionId = typeof object.id === "string" && object.id.startsWith("cs_")
    ? object.id
    : typeof metadata.stripeSessionId === "string"
      ? metadata.stripeSessionId
      : null;
  const paymentIntentId =
    paymentIntentIdOf(object.payment_intent) ||
    (typeof object.id === "string" && object.id.startsWith("pi_") ? object.id : null);

  await logStripeEvent({
    stripeEventId: event.id,
    eventType: event.type,
    orderId: metadata.orderId || null,
    portraitId: metadata.portraitId || null,
    stripeSessionId,
    paymentIntentId,
    status: typeof object.status === "string" ? object.status : null,
    amount:
      typeof object.amount_total === "number"
        ? object.amount_total
        : typeof object.amount === "number"
          ? object.amount
          : null,
    currency: typeof object.currency === "string" ? object.currency : null,
    summary: {
      created: event.created,
      livemode: event.livemode,
      paymentStatus: typeof object.payment_status === "string" ? object.payment_status : null,
      lastPaymentError:
        typeof object.last_payment_error === "object" &&
        object.last_payment_error &&
        "message" in object.last_payment_error
          ? object.last_payment_error.message
          : null,
    },
  });
}

async function handlePaymentIntentFailed(paymentIntent: Stripe.PaymentIntent) {
  const sessions = await getStripe().checkout.sessions.list({
    payment_intent: paymentIntent.id,
    limit: 1,
  });
  const session = sessions.data[0];
  const orderId = session?.metadata?.orderId || paymentIntent.metadata?.orderId || null;
  const portraitId = session?.metadata?.portraitId || paymentIntent.metadata?.portraitId || null;

  await logAnalyticsEvent({
    eventName: "payment_failed",
    orderId,
    portraitId,
    stripeSessionId: session?.id || null,
    metadata: {
      paymentIntentId: paymentIntent.id,
      status: paymentIntent.status,
      lastPaymentError: paymentIntent.last_payment_error?.message || null,
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
    },
  });
}

async function handleCheckoutAsyncPaymentFailed(session: Stripe.Checkout.Session) {
  const orderId = session.metadata?.orderId || null;
  if (orderId) {
    await prisma.order.updateMany({
      where: { id: orderId, stripeSessionId: session.id, status: "pending" },
      data: { status: "failed" },
    });
  }
  await logAnalyticsEvent({
    eventName: "checkout_async_payment_failed",
    orderId,
    portraitId: session.metadata?.portraitId || null,
    stripeSessionId: session.id,
    metadata: {
      status: session.status,
      paymentStatus: session.payment_status,
      amount: session.amount_total,
      currency: session.currency,
    },
  });
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session, purchasedAt: Date) {
  if (session.mode === "payment" && session.payment_status !== "paid") return;

  const orderId = session.metadata?.orderId;

  // -------------------------------------------------------------------------
  // PORTRAIT PURCHASE FLOW
  // Detected by presence of orderId in metadata (set by /api/orders/create)
  // -------------------------------------------------------------------------
  if (orderId) {
    await handlePortraitCheckoutCompleted(session, orderId, purchasedAt);
    return;
  }

  // -------------------------------------------------------------------------
  // CREDIT PACK FLOW
  // Detected by packSku in metadata (set by /api/packs/checkout).
  // Must run before the subscription fallthrough, which errors on
  // missing metadata.userId.
  // -------------------------------------------------------------------------
  const packSku = session.metadata?.packSku;
  if (packSku) {
    await handlePackCheckoutCompleted(session, packSku, purchasedAt);
    return;
  }

  // -------------------------------------------------------------------------
  // SUBSCRIPTION FLOW (existing behavior)
  // -------------------------------------------------------------------------
  const userId = session.metadata?.userId;
  const customerId = session.customer as string;
  const subscriptionId = session.subscription as string;

  if (!userId) {
    console.error("No userId in checkout session metadata — not a portrait order or subscription");
    return;
  }

  // Update user with Stripe customer ID
  await prisma.user.update({
    where: { id: userId },
    data: { stripeCustomerId: customerId },
  });

  // Fetch the subscription details
  const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
  await handleSubscriptionUpdated(subscription);
}

async function handlePackCheckoutCompleted(
  session: Stripe.Checkout.Session,
  packSku: string,
  purchasedAt: Date
) {
  const userId = session.metadata?.packUserId;
  if (!userId) {
    // Should be impossible — /api/packs/checkout requires Clerk auth.
    // Fail loud: without a userId there is no account to credit.
    throw new Error(
      `[stripe-webhook] Pack checkout ${session.id} (${packSku}) has no packUserId — cannot grant credits`
    );
  }

  const pack = await resolvePackPrice(packSku);
  const credits = pack?.credits ?? parseInt(session.metadata?.credits || "0");
  if (!credits || credits <= 0) {
    throw new Error(
      `[stripe-webhook] Pack checkout ${session.id}: unknown SKU ${packSku} and no credits in metadata — cannot grant`
    );
  }

  const result = await grantPackCredits({
    userId,
    packSku,
    credits,
    stripeSessionId: session.id,
  });

  if (result.granted) {
    console.log(
      `[stripe-webhook] Granted ${credits} credits (${packSku}) to user ${userId} for session ${session.id}`
    );
  }

  const amountCents = session.amount_total ?? pack?.unitAmount ?? 0;
  const email = session.customer_details?.email || null;

  // Sent on the replay path too. The only way we reach this with the grant
  // already recorded is a previous attempt that failed AFTER writing the
  // ledger row — most likely here. A duplicate confirmation is a far smaller
  // problem than a customer who paid and heard nothing.
  if (email) {
    await sendPostPaymentEmail(`Pack checkout ${session.id} (${packSku})`, () =>
      sendPackPurchaseEmail({
        to: email,
        name: session.customer_details?.name || undefined,
        packName: pack?.name || packSku,
        credits,
        amount: amountCents,
        currency: (session.currency || "usd").toUpperCase(),
      })
    );
  } else {
    // The credits ARE granted, so this must not throw and unwind the webhook —
    // but a paid customer with no confirmation has to be visible in the logs.
    console.error(
      `[stripe-webhook] Pack checkout ${session.id} (${packSku}) has no customer email — credits granted, confirmation NOT sent`
    );
  }

  if (email) {
    await captureBuyer({
      stripeSessionId: session.id,
      email,
      purchasedAt,
      name: session.customer_details?.name,
      purchaseType: "pack",
      style: pack?.name || packSku,
    });
  }

  if (result.alreadyGranted) {
    return; // webhook replay — do not re-fire the Purchase pixels
  }

  await trackTikTokEvent({
    event: "Purchase",
    eventId: `purchase_pack_${session.id}`,
    url: `${process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app"}/api/packs/checkout`,
    email,
    externalId: userId,
    ttclid: session.metadata?.ttclid || null,
    ttp: session.metadata?.ttp || null,
    value: amountCents / 100,
    currency: "USD",
    contentId: packSku,
    contentName: pack?.name || packSku,
  });
  await trackMetaEvent({
    event: "Purchase",
    eventId: `purchase_pack_${session.id}`,
    url: `${process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app"}/api/packs/checkout`,
    email,
    externalId: userId,
    fbc: session.metadata?.fbc || null,
    fbp: session.metadata?.fbp || null,
    value: amountCents / 100,
    currency: "USD",
    contentId: packSku,
    contentName: pack?.name || packSku,
  });
}

async function handlePortraitCheckoutCompleted(
  session: Stripe.Checkout.Session,
  orderId: string,
  purchasedAt: Date
) {
  const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";
  const MAX_DOWNLOADS = parseInt(process.env.PORTRAIT_MAX_DOWNLOADS || "5");
  const EXPIRY_HOURS = parseInt(process.env.PORTRAIT_DOWNLOAD_EXPIRY_HOURS || "72");

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      type: true,
      stripeSessionId: true,
      email: true,
      name: true,
      portraitId: true,
      shippingName: true,
      printSize: true,
      printProductSku: true,
      printFrame: true,
      amount: true,
      currency: true,
      portrait: {
        select: {
          previewImageUrl: true,
          hiResImageUrl: true,
          stylePackSlug: true,
          styleVariantSlug: true,
          subjectType: true,
        },
      },
    },
  });

  if (!order) {
    console.error(`[stripe-webhook] Order not found: ${orderId}`);
    return;
  }

  const paymentIntentId = paymentIntentIdOf(session.payment_intent);
  if (
    session.mode !== "payment" ||
    session.payment_status !== "paid" ||
    !paymentIntentId ||
    order.stripeSessionId !== session.id ||
    order.type !== session.metadata?.orderType ||
    order.portraitId !== session.metadata?.portraitId ||
    order.currency !== session.currency ||
    order.amount !== session.amount_subtotal
  ) {
    await logAnalyticsEvent({
      eventName: "purchase_reconciliation_required",
      orderId,
      portraitId: order.portraitId,
      stripeSessionId: session.id,
    });
    console.error("[stripe-webhook] Checkout did not match its portrait order", { orderId });
    return;
  }

  // Resolve customer email — Stripe captures it at checkout even for guests
  const customerEmail =
    session.customer_details?.email || order.email;
  const customerName =
    session.customer_details?.name || order.name || undefined;

  const shippingDetails = session.collected_information?.shipping_details;
  const shippingAddress = shippingDetails?.address;
  const settled = await prisma.$transaction(async (tx) => {
    const paidOrder = await tx.order.updateMany({
      where: {
        id: orderId,
        stripeSessionId: session.id,
        status: { in: ["pending", "failed"] },
        stripePaymentIntentId: null,
        fulfillmentOrderId: null,
      },
      data: {
        status: "paid",
        email: customerEmail,
        name: customerName || null,
        stripePaymentIntentId: paymentIntentId,
        ...(order.type === "digital" ? {
          maxDownloads: MAX_DOWNLOADS,
          downloadExpiresAt: new Date(Date.now() + EXPIRY_HOURS * 3600 * 1000),
        } : shippingAddress ? {
          shippingName: shippingDetails?.name || null,
          shippingLine1: shippingAddress.line1 || null,
          shippingLine2: shippingAddress.line2 || null,
          shippingCity: shippingAddress.city || null,
          shippingState: shippingAddress.state || null,
          shippingZip: shippingAddress.postal_code || null,
          shippingCountry: shippingAddress.country || null,
        } : {}),
      },
    });
    if (!paidOrder.count) return false;

    await tx.portrait.update({
      where: { id: order.portraitId },
      data: { status: "purchased" },
    });
    return true;
  });
  if (!settled) return;

  await logAnalyticsEvent({
    eventName: "purchase_completed",
    orderId,
    portraitId: order.portraitId,
    stripeSessionId: session.id,
    metadata: { type: order.type, amount: order.amount, currency: order.currency },
  });

  const stylePackLabel = (order.portrait?.stylePackSlug || "Portrait").replace(/-/g, " ");
  const styleVariantLabel = (order.portrait?.styleVariantSlug || "").replace(/-/g, " ");

  // Run secondary integrations after the fulfillment response so their
  // latency or failure cannot strand a paid portrait.
  after(async () => {
    const tracking = {
      event: "Purchase" as const,
      eventId: `purchase_${order.id}`,
      email: customerEmail,
      value: order.amount / 100,
      currency: (order.currency || "usd").toUpperCase(),
      contentId: order.portraitId,
      contentName: `${stylePackLabel} ${styleVariantLabel}`.trim(),
      url: `${BASE_URL}/portraits/${order.portraitId}/success`,
    };
    const results = await Promise.allSettled([
      trackTikTokEvent({
        ...tracking,
        ttclid: session.metadata?.ttclid || null,
        ttp: session.metadata?.ttp || null,
      }),
      trackMetaEvent({
        ...tracking,
        fbc: session.metadata?.fbc || null,
        fbp: session.metadata?.fbp || null,
      }),
      captureBuyer({
        stripeSessionId: session.id,
        email: customerEmail,
        purchasedAt,
        name: customerName,
        purchaseType: order.type === "print" ? "print" : "digital",
        subjectType: order.portrait?.subjectType,
        style: tracking.contentName,
        orderId: order.id,
      }),
    ]);

    if (results.some((result) => result.status === "rejected")) {
      console.error("[stripe-webhook] Purchase follow-up integration failed", { orderId });
    }
  });

  if (order.type === "digital") {
    // Generate download token and send email
    const downloadUrl = buildDownloadPageUrl(orderId, BASE_URL);
    const sent = await sendPostPaymentEmail(`Digital order ${orderId}`, () =>
      sendDigitalPurchaseEmail({
        to: customerEmail,
        name: customerName,
        orderRef: orderId.slice(0, 8).toUpperCase(),
        downloadUrl,
        downloadExpiresHours: EXPIRY_HOURS,
        maxDownloads: MAX_DOWNLOADS,
        stylePackName: stylePackLabel,
        styleVariantName: styleVariantLabel,
        previewImageUrl: order.portrait?.previewImageUrl || undefined,
        amount: order.amount,
        currency: order.currency,
      })
    );

    await logAnalyticsEvent({
      eventName: sent ? "digital_delivery_email_sent" : "digital_delivery_email_failed",
      orderId,
      portraitId: order.portraitId,
      stripeSessionId: session.id,
    });
  } else {
    // Receipt mail should never delay the provider submission.
    const shippingDisplayAddress = shippingAddress
      ? [
          shippingAddress.line1,
          shippingAddress.line2,
          `${shippingAddress.city}, ${shippingAddress.state} ${shippingAddress.postal_code}`,
          shippingAddress.country,
        ]
          .filter(Boolean)
          .join("\n")
      : "Shipping address pending";

    after(async () => {
      const sent = await sendPostPaymentEmail(`Print order ${orderId}`, () =>
        sendPrintPurchaseEmail({
          to: customerEmail,
          name: customerName,
          orderRef: orderId.slice(0, 8).toUpperCase(),
          stylePackName: stylePackLabel,
          styleVariantName: styleVariantLabel,
          printSize: order.printSize || "Custom",
          amount: order.amount,
          currency: order.currency,
          shippingName: shippingDetails?.name || customerName || "",
          shippingAddress: shippingDisplayAddress,
          previewImageUrl: order.portrait?.previewImageUrl || undefined,
        })
      );

      if (!sent) {
        await logAnalyticsEvent({
          eventName: "print_confirmation_email_failed",
          orderId,
          portraitId: order.portraitId,
          stripeSessionId: session.id,
        });
      }
    });

    // --- PRINT FULFILLMENT ---
    // A print needs the ×4 UPSCALED hi-res — the preview path stores only the
    // ~1MP native source, which would print soft at 8x10. So upscale FIRST, then
    // submit to Gelato (Prodigi is the fallback inside the fulfillment service)
    // with the delivery-grade URL. If the upscale fails for good, do NOT submit a
    // low-res print: flag submission_blocked_pending_upscale for a manual retry
    // via /api/print/order. Nothing here fails the webhook (payment already settled).
    const haveShipping = Boolean(
      shippingAddress &&
        shippingAddress.line1 &&
        shippingAddress.city &&
        shippingAddress.postal_code &&
        shippingAddress.country
    );

    if (!haveShipping) {
      console.warn(
        `[stripe-webhook] Skipping print fulfillment submission for order ${orderId}: missing shipping address`
      );
      await recordPrintSubmissionBlock(orderId, "submission_blocked_missing_data");
    } else {
      const upscaleResult = await ensurePortraitUpscaled(order.portraitId);
      if (!upscaleResult.success || !upscaleResult.upscaled || !upscaleResult.hiResImageUrl) {
        console.error(
          `[stripe-webhook] Print order ${orderId}: hi-res upscale did not complete ` +
            `(${upscaleResult.error}); NOT submitting a low-res print. Flag for manual upscale + resubmit.`
        );
        await recordPrintSubmissionBlock(orderId, "submission_blocked_pending_upscale");
      } else {
        try {
          await submitPaidPrint({
            orderId,
            portraitId: order.portraitId,
            hiResImageUrl: upscaleResult.hiResImageUrl,
            sku: order.printProductSku || "ART-8x10",
            frame: order.printFrame || undefined,
            recipient: {
              name: shippingDetails?.name || customerName || "Customer",
              email: customerEmail,
              line1: shippingAddress!.line1!,
              line2: shippingAddress!.line2 || undefined,
              city: shippingAddress!.city!,
              state: shippingAddress!.state || undefined,
              zip: shippingAddress!.postal_code!,
              country: shippingAddress!.country!,
            },
          });
        } catch (fulfillmentError) {
          console.error(
            `[stripe-webhook] Print order ${orderId} requires fulfillment reconciliation`,
            fulfillmentError instanceof Error ? fulfillmentError.name : "UnknownError"
          );
        }
      }
    }
  }
}

/**
 * Refund issued in Stripe (dashboard or API) — take the goods back.
 *
 * Without this, refunding returns the money but leaves the order marked paid,
 * the portrait marked purchased and the download link live.
 *
 * Partial refunds are recorded and escalated, never auto-revoked: a partial is
 * almost always a goodwill gesture or a shipping adjustment, and revoking a
 * download the customer is still entitled to is worse than a human looking at
 * it. Only a full refund revokes.
 */
async function handleChargeRefunded(charge: Stripe.Charge) {
  const paymentIntentId =
    typeof charge.payment_intent === "string"
      ? charge.payment_intent
      : charge.payment_intent?.id ?? null;

  const isFullRefund = charge.amount_refunded >= charge.amount;

  if (!paymentIntentId) {
    console.error(
      `[stripe-webhook] charge.refunded ${charge.id} has no payment_intent — cannot match a purchase, MANUAL REVIEW REQUIRED`
    );
    return;
  }

  const order = await prisma.order.findFirst({
    where: { stripePaymentIntentId: paymentIntentId },
    select: {
      id: true,
      type: true,
      status: true,
      email: true,
      portraitId: true,
      fulfillmentOrderId: true,
      fulfillmentStatus: true,
    },
  });

  if (order) {
    await refundPortraitOrder(order, charge, isFullRefund);
    return;
  }

  // No order row means this was a credit-pack purchase — packs write a
  // CreditLedger row, not an Order. The charge carries no session id, so
  // resolve the checkout session that produced this payment intent.
  const sessions = await getStripe().checkout.sessions.list({
    payment_intent: paymentIntentId,
    limit: 1,
  });
  const session = sessions.data[0];
  const packSku = session?.metadata?.packSku;

  if (!session || !packSku) {
    console.error(
      `[stripe-webhook] charge.refunded ${charge.id} (pi ${paymentIntentId}): no order and no pack checkout found — MANUAL REVIEW REQUIRED`
    );
    return;
  }

  await clawBackPackCredits(session, packSku, charge, isFullRefund);
}

async function refundPortraitOrder(
  order: {
    id: string;
    type: string;
    status: string;
    email: string;
    portraitId: string;
    fulfillmentOrderId: string | null;
    fulfillmentStatus: string | null;
  },
  charge: Stripe.Charge,
  isFullRefund: boolean
) {
  if (!isFullRefund) {
    console.error(
      `[stripe-webhook] PARTIAL REFUND on order ${order.id} (${charge.amount_refunded} of ${charge.amount} ${charge.currency}) — access left intact, MANUAL REVIEW REQUIRED`
    );
    return;
  }

  if (order.status === "refunded") {
    return; // webhook replay
  }

  // status alone closes the download: /api/orders/download rejects anything
  // that is not paid|fulfilled, and /api/orders/[id] only hands out the link
  // on "paid". The expiry is belt-and-braces for a link already in an inbox.
  await prisma.order.update({
    where: { id: order.id },
    data: { status: "refunded", downloadExpiresAt: new Date() },
  });

  // Back to preview: the customer no longer owns the hi-res, and the portrait
  // rejoins the unpurchased pool the terms cover.
  await prisma.portrait.update({
    where: { id: order.portraitId },
    data: { status: "preview" },
  });

  if (order.type === "print" && order.fulfillmentOrderId) {
    // The fulfiller has already been paid and the print may be in the post. Nothing
    // here can recall it — this is a real cost that a human has to see.
    console.error(
      `[stripe-webhook] Order ${order.id} refunded but print ${order.fulfillmentOrderId} was already sent to fulfillment (${order.fulfillmentStatus ?? "unknown"}) — COST NOT RECOVERABLE, cancel with the provider manually if it has not shipped`
    );
  }

  console.log(
    `[stripe-webhook] Order ${order.id} (${order.type}) refunded in full — download revoked, portrait ${order.portraitId} reverted to preview`
  );
}

async function clawBackPackCredits(
  session: Stripe.Checkout.Session,
  packSku: string,
  charge: Stripe.Charge,
  isFullRefund: boolean
) {
  const userId = session.metadata?.packUserId;
  if (!userId) {
    console.error(
      `[stripe-webhook] Pack refund for session ${session.id} (${packSku}) has no packUserId — CREDITS NOT CLAWED BACK, MANUAL REVIEW REQUIRED`
    );
    return;
  }

  if (!isFullRefund) {
    console.error(
      `[stripe-webhook] PARTIAL REFUND on pack ${packSku} for user ${userId} (${charge.amount_refunded} of ${charge.amount}) — credits left intact, MANUAL REVIEW REQUIRED`
    );
    return;
  }

  const pack = await resolvePackPrice(packSku);
  const credits = pack?.credits ?? parseInt(session.metadata?.credits || "0");
  if (!credits || credits <= 0) {
    console.error(
      `[stripe-webhook] Pack refund ${session.id}: unknown SKU ${packSku} and no credits in metadata — CREDITS NOT CLAWED BACK, MANUAL REVIEW REQUIRED`
    );
    return;
  }

  try {
    // The grant row already holds the raw session id in the unique column, so
    // the reversal keys off a prefixed form — same replay protection, no clash.
    await prisma.creditLedger.create({
      data: {
        userId,
        delta: -credits,
        reason: "refund",
        stripeSessionId: `refund_${session.id}`,
        packSku,
      },
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return; // webhook replay
    }
    throw err;
  }

  const balance = await getCreditBalance(userId);
  if (balance < 0) {
    // They spent credits before the refund landed. The negative balance is
    // correct and blocks further redemption, but somebody got portraits for
    // free and that has to be visible.
    console.error(
      `[stripe-webhook] Pack ${packSku} refunded for user ${userId}: balance is now ${balance} — credits were spent before the refund, MANUAL REVIEW REQUIRED`
    );
  }

  console.log(
    `[stripe-webhook] Pack ${packSku} refunded for user ${userId} — ${credits} credits reversed, balance ${balance}`
  );
}

async function handleSubscriptionUpdated(subscription: Stripe.Subscription) {
  const customerId = subscription.customer as string;

  // Find user by Stripe customer ID
  const user = await prisma.user.findUnique({
    where: { stripeCustomerId: customerId },
  });

  if (!user) {
    console.error(`No user found for customer: ${customerId}`);
    return;
  }

  // Determine plan from price ID
  const item = subscription.items.data[0];
  if (!item) {
    console.error(
      `[stripe-webhook] Subscription ${subscription.id} has no price ID — cannot resolve a plan, skipping (fail-closed)`
    );
    return;
  }
  const priceId = item.price.id;
  const currentPeriodEnd = new Date(item.current_period_end * 1000);
  const plan = PRICE_TO_PLAN[priceId] || "FREE";
  const config = PLAN_CONFIG[plan];

  // Map Stripe status to our enum
  const statusMap: Record<string, SubscriptionStatus> = {
    trialing: "TRIALING",
    active: "ACTIVE",
    canceled: "CANCELED",
    incomplete: "INCOMPLETE",
    incomplete_expired: "INCOMPLETE_EXPIRED",
    past_due: "PAST_DUE",
    unpaid: "UNPAID",
    paused: "PAUSED",
  };

  const stripeStatus = statusMap[subscription.status] || "INCOMPLETE";

  // Upsert subscription
  await prisma.subscription.upsert({
    where: { userId: user.id },
    update: {
      stripeSubscriptionId: subscription.id,
      stripePriceId: priceId,
      stripeCurrentPeriodEnd: currentPeriodEnd,
      stripeStatus,
      plan,
      ...config,
    },
    create: {
      userId: user.id,
      stripeSubscriptionId: subscription.id,
      stripePriceId: priceId,
      stripeCurrentPeriodEnd: currentPeriodEnd,
      stripeStatus,
      plan,
      ...config,
      imagesUsedThisPeriod: 0,
    },
  });
}

async function handleSubscriptionDeleted(subscription: Stripe.Subscription) {
  const customerId = subscription.customer as string;

  const user = await prisma.user.findUnique({
    where: { stripeCustomerId: customerId },
  });

  if (!user) return;

  // Downgrade to free plan
  await prisma.subscription.update({
    where: { userId: user.id },
    data: {
      stripeStatus: "CANCELED",
      plan: "FREE",
      ...PLAN_CONFIG.FREE,
    },
  });
}

async function handleInvoicePaid(invoice: Stripe.Invoice) {
  const subscriptionRef = invoice.parent?.subscription_details?.subscription;
  const subscriptionId =
    typeof subscriptionRef === "string" ? subscriptionRef : subscriptionRef?.id;

  if (!subscriptionId) return;

  // Reset usage for new billing period
  const subscription = await prisma.subscription.findUnique({
    where: { stripeSubscriptionId: subscriptionId },
  });

  if (subscription) {
    await prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        creditsUsed: 0,
        imagesUsedThisPeriod: 0,
        creditsResetAt: new Date(),
      },
    });
  }
}

async function handleInvoiceFailed(invoice: Stripe.Invoice) {
  const customerId = invoice.customer as string;

  const user = await prisma.user.findUnique({
    where: { stripeCustomerId: customerId },
  });

  if (!user) return;

  // Mark subscription as past due
  await prisma.subscription.update({
    where: { userId: user.id },
    data: {
      stripeStatus: "PAST_DUE",
    },
  });
}
