import { prisma } from "@/lib/prisma";
import { logAnalyticsEvent } from "./analytics";
import { sendShippingUpdateEmail } from "./email-notification";
import { readGelatoOrderStatus } from "./gelato-order-status";
import { getGelatoOrder } from "./print-fulfillment";

const BATCH_SIZE = 10;
const FAILED_STAGES = new Set(["failed", "canceled", "cancelled"]);
const TERMINAL_STATUSES = ["gelato:failed", "gelato:canceled", "gelato:cancelled"];

async function reconcileOrder(order: {
  id: string;
  portraitId: string;
  email: string;
  name: string | null;
  fulfillmentOrderId: string | null;
}) {
  if (!order.fulfillmentOrderId) return;

  const state = readGelatoOrderStatus(await getGelatoOrder(order.fulfillmentOrderId), {
    orderId: order.id,
    providerOrderId: order.fulfillmentOrderId,
  });
  if (!state) throw new Error("Gelato order reference or status did not match");

  const providerOrder = {
    id: order.id,
    type: "print",
    fulfillmentProvider: "gelato",
    fulfillmentOrderId: order.fulfillmentOrderId,
  };
  const fulfillmentStatus = `gelato:${state.stage}`;

  const shipmentStage = state.stage === "shipped" || state.stage === "delivered" ? state.stage : null;
  if (!shipmentStage) {
    const updated = await prisma.order.updateMany({
      where: {
        ...providerOrder,
        status: { in: ["paid", "fulfilled"] },
        OR: [
          { fulfillmentStatus: null },
          { fulfillmentStatus: { notIn: TERMINAL_STATUSES } },
        ],
      },
      data: { fulfillmentStatus },
    });
    if (updated.count && FAILED_STAGES.has(state.stage)) {
      await logAnalyticsEvent({
        eventName: "print_fulfillment_failed",
        orderId: order.id,
        portraitId: order.portraitId,
        metadata: { provider: "gelato", stage: state.stage },
      });
    }
    return;
  }

  const trackingRecorded = await prisma.$transaction(async (tx) => {
    await tx.order.updateMany({
      where: { ...providerOrder, status: { in: ["paid", "fulfilled", "shipped"] } },
      data: { status: shipmentStage, fulfillmentStatus },
    });

    if (!state.trackingNumber) return false;
    const result = await tx.order.updateMany({
      where: { ...providerOrder, status: shipmentStage, trackingNumber: null, trackingUrl: null },
      data: { trackingNumber: state.trackingNumber, trackingUrl: state.trackingUrl },
    });
    if (!result.count && state.trackingUrl) {
      await tx.order.updateMany({
        where: { ...providerOrder, status: shipmentStage, trackingNumber: state.trackingNumber, trackingUrl: null },
        data: { trackingUrl: state.trackingUrl },
      });
    }
    return result.count > 0;
  });

  if (shipmentStage === "shipped" && trackingRecorded && state.trackingNumber && order.email) {
    try {
      await sendShippingUpdateEmail({
        to: order.email,
        name: order.name || undefined,
        orderRef: order.id.slice(0, 8).toUpperCase(),
        trackingNumber: state.trackingNumber,
        trackingUrl: state.trackingUrl || `https://www.google.com/search?q=${encodeURIComponent(state.trackingNumber)}`,
        carrier: state.carrier,
      });
    } catch {
      await logAnalyticsEvent({
        eventName: "shipping_notification_failed",
        orderId: order.id,
        portraitId: order.portraitId,
        metadata: { provider: "gelato" },
      });
    }
  }
}

export async function reconcileGelatoOrders() {
  const orders = await prisma.order.findMany({
    where: {
      type: "print",
      fulfillmentProvider: "gelato",
      fulfillmentOrderId: { not: null },
      OR: [
        {
          status: { in: ["paid", "fulfilled"] },
          OR: [
            { fulfillmentStatus: null },
            { fulfillmentStatus: { notIn: TERMINAL_STATUSES } },
          ],
        },
        { status: "shipped" },
      ],
    },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: BATCH_SIZE,
    select: {
      id: true,
      portraitId: true,
      email: true,
      name: true,
      fulfillmentOrderId: true,
    },
  });

  const results = await Promise.allSettled(orders.map(reconcileOrder));
  const failed = results.filter((result, index) => {
    if (result.status === "fulfilled") return false;
    console.error("[gelato-reconcile] Order status lookup failed", {
      orderId: orders[index].id,
      reason: result.reason instanceof Error && /^Gelato API returned HTTP \d{3}/.test(result.reason.message)
        ? result.reason.message
        : "unavailable or mismatched provider response",
    });
    return true;
  }).length;

  return { checked: orders.length, failed };
}
