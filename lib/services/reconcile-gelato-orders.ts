import { prisma } from "@/lib/prisma";
import { logAnalyticsEvent } from "./analytics";
import { sendShippingUpdateEmail } from "./email-notification";
import { findUniqueGelatoOrderId, readGelatoOrderStatus } from "./gelato-order-status";
import { getGelatoOrder, searchGelatoOrders } from "./print-fulfillment";

const BATCH_SIZE = 10;
const FAILED_STAGES = new Set(["failed", "canceled", "cancelled"]);
const TERMINAL_STATUSES = ["gelato:failed", "gelato:canceled", "gelato:cancelled"];

type ReconciliationOrder = {
  id: string;
  portraitId: string;
  email: string;
  name: string | null;
  fulfillmentOrderId: string | null;
};

async function reconcileOrder(order: ReconciliationOrder, verified?: NonNullable<ReturnType<typeof readGelatoOrderStatus>>) {
  if (!order.fulfillmentOrderId) return;

  const state = verified ?? readGelatoOrderStatus(await getGelatoOrder(order.fulfillmentOrderId), {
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

async function recoverMissingGelatoReferences() {
  const pending = await prisma.order.findMany({
    where: {
      type: "print",
      status: "paid",
      fulfillmentOrderId: null,
      AND: [
        { OR: [{ fulfillmentProvider: null }, { fulfillmentProvider: "gelato" }] },
        {
          OR: [
            { fulfillmentStatus: { in: ["submission_failed", "submission_needs_reconciliation"] } },
            { fulfillmentStatus: "submission_in_progress", updatedAt: { lt: new Date(Date.now() - 30 * 60000) } },
          ],
        },
      ],
    },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: BATCH_SIZE,
    select: {
      id: true,
      portraitId: true,
      email: true,
      name: true,
      updatedAt: true,
      fulfillmentProvider: true,
      fulfillmentStatus: true,
    },
  });

  if (!pending.length) return { searched: 0, recovered: 0, unresolved: 0 };
  const matches = await searchGelatoOrders(pending.map((order) => order.id));

  const results = await Promise.allSettled(pending.map(async (order) => {
    const providerOrderId = findUniqueGelatoOrderId(matches, order.id);
    if (!providerOrderId) return false;
    const state = readGelatoOrderStatus(await getGelatoOrder(providerOrderId), {
      providerOrderId,
      orderId: order.id,
      portraitId: order.portraitId,
    });
    if (!state) return false;

    // An operator, refund, or another worker may resolve the order while the
    // provider reads are in flight. Only link the unchanged paid order.
    const adopted = await prisma.order.updateMany({
      where: {
        id: order.id,
        type: "print",
        status: "paid",
        fulfillmentOrderId: null,
        fulfillmentProvider: order.fulfillmentProvider,
        fulfillmentStatus: order.fulfillmentStatus,
        updatedAt: order.updatedAt,
      },
      data: {
        fulfillmentProvider: "gelato",
        fulfillmentOrderId: providerOrderId,
        status: FAILED_STAGES.has(state.stage) ? "paid" : "fulfilled",
        fulfillmentStatus: "gelato:recovered",
      },
    });
    if (!adopted.count) return false;
    // The existing workflow records tracking and deduplicates notification.
    // If it fails after adoption, the next run can use the stored reference.
    try {
      await reconcileOrder({ ...order, fulfillmentOrderId: providerOrderId }, state);
    } catch {
      console.error("[gelato-reconcile] Recovered order awaits status sync");
    }
    return true;
  }));

  const unresolved = pending.filter((_, index) => {
    const result = results[index];
    return result.status === "rejected" || !result.value;
  });
  if (unresolved.length) {
    // Rotate unresolved lookups behind older rows, so a permanent miss cannot
    // occupy the entire batch. Preserve any change made since the lookup began.
    await prisma.order.updateMany({
      where: {
        type: "print", status: "paid", fulfillmentOrderId: null,
        OR: unresolved.map(({ id, updatedAt }) => ({ id, updatedAt })),
      },
      data: { updatedAt: new Date() },
    });
  }
  return { searched: pending.length, recovered: pending.length - unresolved.length, unresolved: unresolved.length };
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

  const results = await Promise.allSettled(orders.map((order) => reconcileOrder(order)));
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

  const referenceRecovery = await recoverMissingGelatoReferences().catch(() => {
    console.error("[gelato-reconcile] Missing reference search unavailable");
    return { unavailable: true };
  });

  return { checked: orders.length, failed, referenceRecovery };
}
