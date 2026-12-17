import { prisma } from "@/lib/prisma";
import { logAnalyticsEvent } from "./analytics";
import { sendShippingUpdateEmail } from "./email-notification";
import { matchGelatoOrder, readGelatoOrderStatus } from "./gelato-order-status";
import { getGelatoOrder, getProdigiOrderStatus, isProdigiSandbox, searchGelatoOrders, searchProdigiOrders } from "./print-fulfillment";

import { matchProdigiOrder } from "./prodigi-order-match";
import { applyProdigiOrderUpdate } from "./prodigi-order-update";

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

async function recoverMissingPrintReferences() {
  const pending = await prisma.order.findMany({
    where: {
      type: "print",
      status: "paid",
      fulfillmentOrderId: null,
      AND: [
        { OR: [{ fulfillmentProvider: null }, { fulfillmentProvider: { in: ["gelato", "prodigi"] } }] },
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
  const gelatoIds = pending.filter((order) => order.fulfillmentProvider !== "prodigi").map((order) => order.id);
  const prodigiIds = pending.filter((order) => order.fulfillmentProvider !== "gelato").map((order) => order.id);
  const [gelato, prodigi] = await Promise.allSettled([
    gelatoIds.length ? searchGelatoOrders(gelatoIds) : undefined,
    prodigiIds.length ? searchProdigiOrders(prodigiIds) : undefined,
  ]);

  const results = await Promise.allSettled(pending.map(async (order) => {
    const gelatoMatch = order.fulfillmentProvider === "prodigi" ? { kind: "absent" } as const
      : matchGelatoOrder(gelato.status === "fulfilled" ? gelato.value : undefined, order.id);
    const prodigiMatch = order.fulfillmentProvider === "gelato" ? { kind: "absent" } as const
      : matchProdigiOrder(prodigi.status === "fulfilled" ? prodigi.value : undefined, {
        orderId: order.id, portraitId: order.portraitId, environment: isProdigiSandbox() ? "sandbox" : "production",
      });

    let match: { provider: "gelato" | "prodigi"; id: string; failed: boolean; sync: () => Promise<void> };
    if (gelatoMatch.kind === "found" && prodigiMatch.kind === "absent") {
      const state = readGelatoOrderStatus(await getGelatoOrder(gelatoMatch.id), {
        providerOrderId: gelatoMatch.id, orderId: order.id, portraitId: order.portraitId,
      });
      if (!state) return false;
      match = {
        provider: "gelato", id: gelatoMatch.id, failed: FAILED_STAGES.has(state.stage),
        sync: () => reconcileOrder({ ...order, fulfillmentOrderId: gelatoMatch.id }, state),
      };
    } else if (prodigiMatch.kind === "found" && gelatoMatch.kind === "absent") {
      match = {
        provider: "prodigi", id: prodigiMatch.id,
        failed: ["Cancelled", "Error"].includes(prodigiMatch.stage),
        sync: () => applyProdigiOrderUpdate(order, prodigiMatch.id, prodigiMatch.stage, prodigiMatch.shipments),
      };
    } else {
      // A missing provider label requires both searches to establish that
      // exactly one provider accepted the submission.
      return false;
    }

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
        fulfillmentProvider: match.provider,
        fulfillmentOrderId: match.id,
        status: match.failed ? "paid" : "fulfilled",
        fulfillmentStatus: "submission_recovered",
      },
    });
    if (!adopted.count) return false;
    // The existing workflow records tracking and deduplicates notification.
    // If it fails after adoption, the next run can use the stored reference.
    try {
      await match.sync();
    } catch {
      console.error("[print-reconcile] Recovered order awaits status sync");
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
  return {
    searched: pending.length,
    recovered: pending.length - unresolved.length,
    unresolved: unresolved.length,
    providerSearchUnavailable: [gelato.status === "rejected" ? "gelato" : null,
      prodigi.status === "rejected" ? "prodigi" : null].filter(Boolean),
  };
}

async function syncRecoveredProdigiOrders() {
  const orders = await prisma.order.findMany({
    where: {
      type: "print", fulfillmentProvider: "prodigi", fulfillmentOrderId: { not: null },
      fulfillmentStatus: "submission_recovered",
      status: { in: ["paid", "fulfilled"] },
    },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: BATCH_SIZE,
    select: { id: true, portraitId: true, email: true, name: true, fulfillmentOrderId: true },
  });
  const results = await Promise.allSettled(orders.map(async (order) => {
    if (!order.fulfillmentOrderId) return;
    const response = await getProdigiOrderStatus(order.fulfillmentOrderId);
    const match = matchProdigiOrder({ outcome: "Ok", hasMore: false, orders: [response] }, {
      orderId: order.id, portraitId: order.portraitId,
      environment: isProdigiSandbox() ? "sandbox" : "production",
    });
    if (match.kind !== "found" || match.id !== order.fulfillmentOrderId) {
      throw new Error("Prodigi order reference did not match");
    }
    await applyProdigiOrderUpdate(order, match.id, match.stage, match.shipments);
  }));
  return { checked: orders.length, failed: results.filter((result) => result.status === "rejected").length };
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

  const prodigiSync = await syncRecoveredProdigiOrders();
  const referenceRecovery = await recoverMissingPrintReferences().catch(() => {
    console.error("[print-reconcile] Missing reference search unavailable");
    return { unavailable: true };
  });

  return { checked: orders.length, failed, referenceRecovery, prodigiSync };
}
