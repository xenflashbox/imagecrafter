import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildDownloadPageUrl } from "./download-token";
import { sendDigitalPurchaseEmail } from "./email-notification";

const REQUESTED = "digital_delivery_email_requested";
const ATTEMPTED = "digital_delivery_email_attempted";
const SENT = "digital_delivery_email_sent";
const FAILED = "digital_delivery_email_failed";
const MAX_ATTEMPTS = 3;
const LEASE_MS = 15 * 60 * 1000;
const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";

export async function queueDigitalDelivery(tx: Prisma.TransactionClient, orderId: string, portraitId: string) {
  await tx.analyticsEvent.create({ data: { eventName: REQUESTED, orderId, portraitId } });
}

export async function deliverDigitalOrder(orderId: string) {
  const order = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"digital-delivery:" + orderId}))`;

    const candidate = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, status: true, type: true, portraitId: true, name: true, email: true,
        amount: true, currency: true, downloadExpiresAt: true, downloadCount: true, maxDownloads: true,
        portrait: { select: { stylePackSlug: true, styleVariantSlug: true, previewImageUrl: true, hiResImageUrl: true } },
      },
    });
    if (!candidate || candidate.type !== "digital" ||
        !["paid", "fulfilled"].includes(candidate.status) ||
        !candidate.downloadExpiresAt || candidate.downloadExpiresAt.getTime() <= Date.now() ||
        !candidate.portrait?.hiResImageUrl || candidate.downloadCount >= candidate.maxDownloads) return null;

    const [requested, sent, attempts] = await Promise.all([
      tx.analyticsEvent.findFirst({ where: { orderId, eventName: { in: [REQUESTED, FAILED] } }, select: { id: true } }),
      tx.analyticsEvent.findFirst({ where: { orderId, eventName: SENT }, select: { id: true } }),
      tx.analyticsEvent.findMany({
        where: { orderId, eventName: ATTEMPTED },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
        take: MAX_ATTEMPTS,
      }),
    ]);
    if (!requested || sent || attempts.length >= MAX_ATTEMPTS ||
        (attempts[0] && attempts[0].createdAt.getTime() > Date.now() - LEASE_MS)) return null;

    await tx.analyticsEvent.create({
      data: { eventName: ATTEMPTED, orderId, portraitId: candidate.portraitId },
    });
    return { ...candidate, expiry: candidate.downloadExpiresAt };
  });

  if (!order) return "skipped";

  let eventName = SENT;
  try {
    await sendDigitalPurchaseEmail({
      to: order.email,
      name: order.name || undefined,
      orderRef: order.id.slice(0, 8).toUpperCase(),
      downloadUrl: buildDownloadPageUrl(order.id, BASE_URL, order.expiry),
      downloadExpiresAt: order.expiry,
      maxDownloads: order.maxDownloads,
      stylePackName: (order.portrait.stylePackSlug || "Portrait").replace(/-/g, " "),
      styleVariantName: (order.portrait.styleVariantSlug || "").replace(/-/g, " "),
      previewImageUrl: order.portrait.previewImageUrl || undefined,
      amount: order.amount,
      currency: order.currency,
    });
  } catch (error) {
    eventName = FAILED;
    console.error("[digital-delivery] Email failed", {
      orderId, error: error instanceof Error ? error.name : "UnknownError",
    });
  }
  await prisma.analyticsEvent.create({
    data: { eventName, orderId, portraitId: order.portraitId },
  });
  return eventName === SENT ? "sent" : "failed";
}

export async function findDigitalDeliveryCandidates() {
  return prisma.$queryRaw<Array<{ id: string }>>`
    SELECT o.id FROM imagecrafter."ic_Order" AS o
    JOIN imagecrafter."ic_Portrait" AS p ON p.id = o."portraitId"
    WHERE o.type = 'digital' AND o.status IN ('paid', 'fulfilled')
      AND o."downloadExpiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      AND o."downloadCount" < o."maxDownloads" AND p."hiResImageUrl" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM imagecrafter."ic_AnalyticsEvent" e
        WHERE e."orderId" = o.id AND e."eventName" IN (${REQUESTED}, ${FAILED})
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
    ORDER BY o."downloadExpiresAt", o.id
    LIMIT 10
  `;
}

export async function retryDigitalDeliveries() {
  const candidates = await findDigitalDeliveryCandidates();
  const results = await Promise.allSettled(candidates.map(({ id }) => deliverDigitalOrder(id)));
  return {
    checked: candidates.length,
    sent: results.filter((r) => r.status === "fulfilled" && r.value === "sent").length,
    failed: results.filter((r) => r.status === "rejected" || r.value === "failed").length,
  };
}
