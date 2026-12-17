/**
 * POST /api/webhooks/prodigi
 *
 * Handles Prodigi CloudEvents webhooks for print order status updates.
 *
 * Verification: PRODIGI_WEBHOOK_SECRET must match the `secret` query param.
 * The secret is embedded in the callbackUrl when creating Prodigi orders.
 *
 * Events handled:
 *   com.prodigi.order.status.stage.changed#InProgress   → update fulfillmentStatus
 *   com.prodigi.order.status.stage.changed#Complete     → update status + tracking, send shipping email
 *   com.prodigi.order.status.stage.changed#Cancelled    → update fulfillmentStatus
 *   com.prodigi.order.status.stage.changed#Error        → update fulfillmentStatus, log issues
 *
 * Apply updates only to an order bound to this Prodigi reference.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  extractTracking,
  type ProdigiWebhookPayload,
} from "@/lib/services/print-fulfillment";
import { verifyProdigiWebhook } from "@/lib/services/prodigi-webhook-auth";
import { logAnalyticsEvent } from "@/lib/services/analytics";
import { sendShippingUpdateEmail } from "@/lib/services/email-notification";

// Prodigi sends POST to this endpoint — must be in publicRoutes (middleware)
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  // --- Verify webhook secret ---
  const { searchParams } = new URL(request.url);
  const secret = searchParams.get("secret");

  if (!verifyProdigiWebhook(secret)) {
    console.error("[prodigi-webhook] Invalid secret — rejecting request");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // --- Parse payload ---
  let payload: ProdigiWebhookPayload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const prodigiOrder = payload?.data?.order;
  const fulfillmentOrderId = prodigiOrder?.id;
  const orderId = prodigiOrder?.merchantReference;
  const stage = prodigiOrder?.status?.stage;

  if (typeof fulfillmentOrderId !== "string" || !fulfillmentOrderId ||
      typeof orderId !== "string" || !orderId || !stage) {
    return NextResponse.json({ error: "Missing order data" }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      type: true,
      email: true,
      name: true,
      portraitId: true,
      fulfillmentProvider: true,
      fulfillmentOrderId: true,
      fulfillmentStatus: true,
    },
  });
  if (!order || order.type !== "print") return NextResponse.json({ received: true });

  // A callback can arrive before the submission request saves the provider ID.
  // Let Prodigi retry without allowing this event to claim an unbound order.
  if (!order.fulfillmentOrderId && order.fulfillmentStatus === "submission_in_progress") {
    return NextResponse.json({ error: "Order submission in progress" }, { status: 503 });
  }

  if (order.fulfillmentOrderId !== fulfillmentOrderId ||
      (order.fulfillmentProvider !== "prodigi" && order.fulfillmentProvider !== null)) {
    return NextResponse.json({ received: true });
  }

  const providerOrder = {
    id: order.id,
    type: "print",
    fulfillmentOrderId,
    OR: [{ fulfillmentProvider: "prodigi" }, { fulfillmentProvider: null }],
  };

  if (stage === "Complete") {
    const { trackingNumber, trackingUrl, carrier } = extractTracking(
      Array.isArray(prodigiOrder.shipments) ? prodigiOrder.shipments : []
    );

    const trackingRecorded = await prisma.$transaction(async (tx) => {
      await tx.order.updateMany({
        where: { ...providerOrder, status: { in: ["paid", "fulfilled"] } },
        data: { fulfillmentProvider: "prodigi", fulfillmentStatus: "Complete", status: "shipped" },
      });

      if (!trackingNumber) return false;
      const recorded = await tx.order.updateMany({
        where: {
          ...providerOrder,
          status: "shipped",
          trackingNumber: null,
        },
        data: { trackingNumber, trackingUrl },
      });
      if (!recorded.count && trackingUrl) {
        await tx.order.updateMany({
          where: { ...providerOrder, status: "shipped", trackingNumber, trackingUrl: null },
          data: { trackingUrl },
        });
      }
      return recorded.count > 0;
    });

    if (trackingRecorded && trackingNumber && order.email) {
      try {
        await sendShippingUpdateEmail({
          to: order.email,
          name: order.name || undefined,
          orderRef: order.id.slice(0, 8).toUpperCase(),
          trackingNumber,
          trackingUrl: trackingUrl || `https://www.google.com/search?q=${encodeURIComponent(trackingNumber)}`,
          carrier: carrier || "Carrier",
        });
      } catch {
        console.error("[prodigi-webhook] Shipping email failed", { orderId });
        await logAnalyticsEvent({
          eventName: "shipping_notification_failed",
          orderId,
          portraitId: order.portraitId,
          metadata: { provider: "prodigi" },
        });
      }
    }
  } else if (stage === "InProgress" || stage === "Cancelled" || stage === "Error") {
    const ignoredStages = ["Complete", "Cancelled", stage];
    const updated = await prisma.order.updateMany({
      where: {
        AND: [
          providerOrder,
          {
            status: { in: ["paid", "fulfilled"] },
            OR: [
              { fulfillmentStatus: null },
              { fulfillmentStatus: { notIn: ignoredStages } },
            ],
          },
        ],
      },
      data: { fulfillmentProvider: "prodigi", fulfillmentStatus: stage },
    });

    if (updated.count && (stage === "Error" || stage === "Cancelled")) {
      await logAnalyticsEvent({
        eventName: "print_fulfillment_failed",
        orderId,
        portraitId: order.portraitId,
        metadata: { provider: "prodigi", stage },
      });
    }
  }

  return NextResponse.json({ received: true });
}
