import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendShippingUpdateEmail } from "./email-notification";

const REQUESTED = "shipping_notification_requested";
const ATTEMPTED = "shipping_notification_attempted";
const SENT = "shipping_notification_sent";
const FAILED = "shipping_notification_failed";
const MAX_ATTEMPTS = 3;
const LEASE_MS = 15 * 60 * 1000;

export async function queueShippingNotification(
  tx: Prisma.TransactionClient,
  order: { id: string; portraitId: string },
  carrier: string | null,
) {
  await tx.analyticsEvent.create({
    data: { eventName: REQUESTED, orderId: order.id, portraitId: order.portraitId, metadata: { carrier } },
  });
}

export async function deliverShippingNotification(orderId: string, send = sendShippingUpdateEmail) {
  const order = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"shipping-notification:" + orderId}))`;

    const candidate = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, portraitId: true, status: true, type: true, name: true, email: true,
        fulfillmentProvider: true, trackingNumber: true, trackingUrl: true,
      },
    });
    if (!candidate || candidate.type !== "print" || !candidate.email ||
        !["shipped", "delivered"].includes(candidate.status) || !candidate.trackingNumber) return null;

    const [request, sent, attempts] = await Promise.all([
      tx.analyticsEvent.findFirst({ where: { orderId, eventName: REQUESTED }, select: { metadata: true } }),
      tx.analyticsEvent.findFirst({ where: { orderId, eventName: SENT }, select: { id: true } }),
      tx.analyticsEvent.findMany({
        where: { orderId, eventName: ATTEMPTED },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
        take: MAX_ATTEMPTS,
      }),
    ]);
    if (!request || sent || attempts.length >= MAX_ATTEMPTS ||
        (attempts[0] && attempts[0].createdAt.getTime() > Date.now() - LEASE_MS)) return null;

    await tx.analyticsEvent.create({ data: { eventName: ATTEMPTED, orderId, portraitId: candidate.portraitId } });
    const meta = request.metadata;
    const carrier = meta && typeof meta === "object" && "carrier" in meta && typeof meta.carrier === "string"
      ? meta.carrier : "Carrier";
    return { ...candidate, trackingNumber: candidate.trackingNumber, carrier };
  });

  if (!order) return "skipped";

  let eventName = SENT;
  try {
    await send({
      to: order.email,
      name: order.name || undefined,
      orderRef: order.id.slice(0, 8).toUpperCase(),
      trackingNumber: order.trackingNumber,
      trackingUrl: order.trackingUrl && /^https?:\/\//i.test(order.trackingUrl)
        ? order.trackingUrl
        : `https://www.google.com/search?q=${encodeURIComponent(order.trackingNumber)}`,
      carrier: order.carrier,
      delivered: order.status === "delivered",
    });
  } catch (error) {
    eventName = FAILED;
    console.error("[shipping-notification] Email failed", { orderId, error: error instanceof Error ? error.name : "UnknownError" });
  }
  await prisma.analyticsEvent.create({
    data: {
      eventName, orderId, portraitId: order.portraitId,
      metadata: { provider: order.fulfillmentProvider },
    },
  });
  return eventName === SENT ? "sent" : "failed";
}

export async function findShippingNotificationCandidates() {
  return prisma.$queryRaw<Array<{ id: string }>>`
    SELECT o.id FROM imagecrafter."ic_Order" AS o
    WHERE o.type = 'print' AND o.status IN ('shipped', 'delivered')
      AND o.email <> '' AND o."trackingNumber" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM imagecrafter."ic_AnalyticsEvent" e
        WHERE e."orderId" = o.id AND e."eventName" = ${REQUESTED}
      )
      AND NOT EXISTS (
        SELECT 1 FROM imagecrafter."ic_AnalyticsEvent" e
        WHERE e."orderId" = o.id AND (
          e."eventName" = ${SENT} OR (e."eventName" = ${ATTEMPTED} AND e."createdAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - (${LEASE_MS} * INTERVAL '1 millisecond'))
        )
      )
      AND (
        SELECT COUNT(*) FROM imagecrafter."ic_AnalyticsEvent" e
        WHERE e."orderId" = o.id AND e."eventName" = ${ATTEMPTED}
      ) < ${MAX_ATTEMPTS}
    ORDER BY o."updatedAt", o.id
    LIMIT 10
  `;
}

export async function retryShippingNotifications() {
  const candidates = await findShippingNotificationCandidates();
  const results = await Promise.allSettled(candidates.map(({ id }) => deliverShippingNotification(id)));
  return {
    checked: candidates.length,
    sent: results.filter((result) => result.status === "fulfilled" && result.value === "sent").length,
    failed: results.filter((result) => result.status === "rejected" || result.value === "failed").length,
  };
}
